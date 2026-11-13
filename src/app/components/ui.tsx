import type { ReactNode } from "react";
import { useEffect } from "react";
import type { CheckOutcome, Verdict } from "../../shared/types";
import { thresholdError } from "../../shared/decision";
import type { OverallStatus } from "../model/status";
import { AlertIcon, ChevronDownIcon, SpinnerIcon, XIcon } from "./icons";

export function Button({
  children,
  variant = "secondary",
  size = "md",
  loading = false,
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
  loading?: boolean;
}) {
  return (
    <button
      {...props}
      type={props.type ?? "button"}
      className={`btn btn--${variant} btn--${size} ${className}`.trim()}
      disabled={props.disabled || loading}
    >
      {loading ? <SpinnerIcon size={16} /> : null}
      {children}
    </button>
  );
}

export function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <section className={`card ${className}`.trim()}>{children}</section>;
}

export function Field({
  label,
  hint,
  error,
  children,
  className = "",
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`field ${className}`.trim()}>
      <span className="field-label">{label}</span>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
      {error ? <span className="field-error">{error}</span> : null}
    </label>
  );
}

export function ThresholdControl({
  yesThreshold,
  noThreshold,
  inverted = false,
  thresholdsEnabled = true,
  onChange,
  onThresholdsEnabledChange,
}: {
  yesThreshold: number;
  noThreshold: number;
  inverted?: boolean;
  thresholdsEnabled?: boolean;
  onChange: (next: { yesThreshold: number; noThreshold: number }) => void;
  onThresholdsEnabledChange?: (enabled: boolean) => void;
}) {
  const error = thresholdError(yesThreshold, noThreshold);
  const passLabel = inverted ? "No at ≥" : "Yes at ≥";
  const failLabel = inverted ? "Yes at ≤" : "No at ≤";
  const enabled = thresholdsEnabled !== false;

  return (
    <div className={`threshold-control ${enabled ? "" : "threshold-control--off"}`.trim()}>
      {onThresholdsEnabledChange ? (
        <label className="threshold-toggle">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => onThresholdsEnabledChange(event.target.checked)}
          />
          <span>Use thresholds</span>
        </label>
      ) : null}
      <div className="threshold-inputs">
        <label className="mini-field mini-field--pass">
          <span>{passLabel}</span>
          <input
            type="number"
            min={0}
            max={1}
            step={0.05}
            value={yesThreshold}
            disabled={!enabled}
            onChange={(event) =>
              onChange({ yesThreshold: Number(event.target.value), noThreshold })
            }
          />
        </label>
        <label className="mini-field mini-field--fail">
          <span>{failLabel}</span>
          <input
            type="number"
            min={0}
            max={1}
            step={0.05}
            value={noThreshold}
            disabled={!enabled}
            onChange={(event) =>
              onChange({ yesThreshold, noThreshold: Number(event.target.value) })
            }
          />
        </label>
      </div>
      <div className="threshold-note">
        {!enabled ? (
          <>
            Thresholds are off. The probability is still available to the pass rule and does not
            gate the default result.
          </>
        ) : error ? (
          <span className="field-error">{error}</span>
        ) : (
          <>
            {inverted ? "No" : "Yes"} probabilities at or above{" "}
            {Math.round(yesThreshold * 100)}% pass; at or below{" "}
            {Math.round(noThreshold * 100)}% fail; the gap is uncertain.
          </>
        )}
      </div>
    </div>
  );
}

export function ProgressBar({
  value,
  total,
  className = "",
}: {
  value: number;
  total: number;
  className?: string;
}) {
  const percent = total <= 0 ? 0 : Math.min(100, Math.max(0, (value / total) * 100));
  return (
    <div
      className={`progress-bar ${className}`.trim()}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={value}
    >
      <span style={{ width: `${percent}%` }} />
    </div>
  );
}

export function Badge({
  children,
  tone = "neutral",
  className = "",
  title,
}: {
  children: ReactNode;
  tone?: "neutral" | "good" | "bad" | "warn" | "info" | "running";
  className?: string;
  title?: string;
}) {
  return (
    <span className={`badge badge--${tone} ${className}`.trim()} title={title}>
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: OverallStatus }) {
  const label = status.tone === "running" ? "Visiting" : status.label;
  return <Badge tone={status.tone}>{status.tone === "running" ? <SpinnerIcon size={12} /> : null}{label}</Badge>;
}

export function OutcomeBadge({
  outcome,
  verdict,
  inverted = false,
}: {
  outcome: CheckOutcome;
  verdict?: Verdict;
  inverted?: boolean;
}) {
  const passLabel = inverted ? "No" : "Yes";
  const failLabel = inverted ? "Yes" : "No";
  if (outcome === "error") return <Badge tone="bad">Error</Badge>;
  if (outcome === "fail") return <Badge tone="bad">{failLabel}</Badge>;
  if (outcome === "uncertain") return <Badge tone="warn">Uncertain</Badge>;
  if (outcome === "unscored") {
    return (
      <Badge tone="neutral" title="Thresholds are off for this check; only its probability is used.">
        Off
      </Badge>
    );
  }
  if (outcome === "pass") return <Badge tone="good">{passLabel}</Badge>;
  return (
    <Badge tone="neutral">
      {verdict === "yes" ? passLabel : verdict === "no" ? failLabel : "—"}
    </Badge>
  );
}

export function Callout({
  tone = "info",
  title,
  children,
  action,
}: {
  tone?: "info" | "warning" | "error" | "success";
  title?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={`callout callout--${tone}`}>
      <div className="callout-icon">
        <AlertIcon size={18} />
      </div>
      <div className="callout-body">
        {title ? <strong>{title}</strong> : null}
        <div>{children}</div>
      </div>
      {action ? <div className="callout-action">{action}</div> : null}
    </div>
  );
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  wide = false,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <div
        className={`modal ${wide ? "modal--wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="modal-header">
          <div>
            <h2>{title}</h2>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Close">
            <XIcon size={20} />
          </button>
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      {icon ? <div className="empty-icon">{icon}</div> : null}
      <h3>{title}</h3>
      {children ? <p>{children}</p> : null}
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  );
}

export function Details({
  summary,
  children,
  className = "",
}: {
  summary: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <details className={`details ${className}`.trim()}>
      <summary>
        <ChevronDownIcon size={16} />
        {summary}
      </summary>
      <div className="details-body">{children}</div>
    </details>
  );
}

export function Spinner({ label = "Working…" }: { label?: string }) {
  return (
    <span className="spinner-row">
      <SpinnerIcon size={16} /> {label}
    </span>
  );
}
