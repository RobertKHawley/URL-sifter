import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ExpressionListEditor } from "./ExpressionListEditor";
import { OutcomeBadge, ThresholdControl } from "./ui";

describe("inverted result presentation", () => {
  it("keeps pass green and fail red while swapping the answer label", () => {
    const pass = renderToStaticMarkup(
      createElement(OutcomeBadge, {
        outcome: "pass",
        verdict: "yes",
        inverted: true,
      }),
    );
    expect(pass).toContain("badge--good");
    expect(pass).toContain(">No</span>");

    const fail = renderToStaticMarkup(
      createElement(OutcomeBadge, {
        outcome: "fail",
        verdict: "no",
        inverted: true,
      }),
    );
    expect(fail).toContain("badge--bad");
    expect(fail).toContain(">Yes</span>");
  });

  it("swaps threshold labels without changing their values", () => {
    const normal = renderToStaticMarkup(
      createElement(ThresholdControl, {
        yesThreshold: 0.8,
        noThreshold: 0.3,
        onChange: () => undefined,
      }),
    );
    expect(normal).toContain("Yes at ≥");
    expect(normal).toContain("No at ≤");
    expect(normal).toContain('value="0.8"');
    expect(normal).toContain('value="0.3"');
    expect(normal.indexOf("mini-field--pass")).toBeLessThan(normal.indexOf("mini-field--fail"));

    const inverted = renderToStaticMarkup(
      createElement(ThresholdControl, {
        yesThreshold: 0.8,
        noThreshold: 0.3,
        inverted: true,
        onChange: () => undefined,
      }),
    );
    expect(inverted).toContain("No at ≥");
    expect(inverted).toContain("Yes at ≤");
    expect(inverted).toContain('value="0.8"');
    expect(inverted).toContain('value="0.3"');
    expect(inverted.indexOf("mini-field--pass")).toBeLessThan(inverted.indexOf("mini-field--fail"));
  });

  it("shows thresholds as off without removing the probability result", () => {
    const control = renderToStaticMarkup(
      createElement(ThresholdControl, {
        yesThreshold: 0.8,
        noThreshold: 0.3,
        thresholdsEnabled: false,
        onChange: () => undefined,
        onThresholdsEnabledChange: () => undefined,
      }),
    );
    expect(control).toContain("Use thresholds");
    expect(control).toContain("Thresholds are off");
    expect(control).toContain("still available to expressions");
    expect(control).toContain("disabled");
    expect(control).toContain("threshold-control--off");

    const badge = renderToStaticMarkup(
      createElement(OutcomeBadge, { outcome: "unscored" }),
    );
    expect(badge).toBe("");
  });
});

describe("expression editor", () => {
  it("renders clickable palettes, typed brackets, and no score threshold", () => {
    const markup = renderToStaticMarkup(
      createElement(ExpressionListEditor, {
        title: "Expressions",
        description: "Description",
        emptyText: "Empty",
        expressions: [
          {
            id: "e1",
            name: "Gate",
            expression: "((f1 + 0.5) > 0.7) AND (COUNT(PASS(f2)) = 1)",
          },
        ],
        refs: [
          { ref: "f1", label: "First" },
          { ref: "f2", label: "Second" },
        ],
        stageLabel: "check",
        onAdd: () => undefined,
        onChange: () => undefined,
        onRemove: () => undefined,
        onMove: () => undefined,
        onDuplicate: () => undefined,
      }),
    );
    expect(markup).toContain("logic-bracket--boolean");
    expect(markup).toContain("logic-bracket--float");
    expect(markup).toContain("logic-bracket--integer");
    expect(markup).toContain("COUNT_TOTAL()");
    expect(markup).toContain("INT_TO_FLOAT()");
    expect(markup).toContain("PASS(f2)");
    expect(markup).toContain("Returns boolean");
    expect(markup).not.toContain("Score threshold");
  });

  it("shows an error for a blank expression", () => {
    const markup = renderToStaticMarkup(
      createElement(ExpressionListEditor, {
        title: "Expressions",
        description: "Description",
        emptyText: "Empty",
        expressions: [{ id: "e1", name: "Blank", expression: "" }],
        refs: [{ ref: "f1", label: "First" }],
        stageLabel: "filter",
        onAdd: () => undefined,
        onChange: () => undefined,
        onRemove: () => undefined,
        onMove: () => undefined,
        onDuplicate: () => undefined,
      }),
    );
    expect(markup).toContain("empty");
  });
});
