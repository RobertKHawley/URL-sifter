import { describe, expect, it } from "vitest";
import { evaluateFilterRule, filterKind, parseNumberValue } from "./filterRule";
import type { Filter } from "./types";

const baseFilter: Filter = {
  id: "f1",
  ref: "f1",
  label: "Rule",
  columnIndex: 2,
  question: "",
  trueCriteria: "",
  falseCriteria: "",
  yesThreshold: 0.7,
  noThreshold: 0.3,
};

const columns = ["Name", "Category", "Price"];
const row = ["Aurora", "Audio", "$1,299.50"];

describe("local filter rules", () => {
  it("defaults to a Jev filter", () => {
    expect(filterKind({})).toBe("jev");
  });

  it("parses numbers with currency and separators", () => {
    expect(parseNumberValue("$1,299.50")).toBe(1299.5);
    expect(parseNumberValue("about 42")).toBe(42);
    expect(parseNumberValue("n/a")).toBeNull();
  });

  it("evaluates numeric comparisons", () => {
    expect(
      evaluateFilterRule(
        {
          ...baseFilter,
          kind: "number",
          numberOperator: "gt",
          numberValue: "1000",
        },
        row,
        columns,
      ),
    ).toMatchObject({ outcome: "pass", value: "$1,299.50" });

    expect(
      evaluateFilterRule(
        {
          ...baseFilter,
          kind: "number",
          numberOperator: "between",
          numberValue: "100",
          numberValue2: "200",
        },
        row,
        columns,
      ),
    ).toMatchObject({ outcome: "fail", verdict: "no" });
  });

  it("evaluates text and category rules", () => {
    expect(
      evaluateFilterRule(
        {
          ...baseFilter,
          columnIndex: 1,
          kind: "text",
          textOperator: "contains",
          textValue: "audio",
        },
        row,
        columns,
      ),
    ).toMatchObject({ outcome: "pass" });

    expect(
      evaluateFilterRule(
        {
          ...baseFilter,
          columnIndex: 1,
          kind: "category",
          categoryMode: "exclude",
          categoryValues: ["Audio"],
        },
        row,
        columns,
      ),
    ).toMatchObject({ outcome: "fail", verdict: "no" });

    expect(
      evaluateFilterRule(
        {
          ...baseFilter,
          columnIndex: 1,
          kind: "category",
          categoryMode: "include",
          categoryValues: ["Audio", "Lighting"],
        },
        row,
        columns,
      ),
    ).toMatchObject({ outcome: "pass", verdict: "yes" });
  });

  it("applies inversion to the local result", () => {
    expect(
      evaluateFilterRule(
        {
          ...baseFilter,
          kind: "text",
          textOperator: "equals",
          textValue: "Lighting",
          inverted: true,
        },
        row,
        columns,
      ),
    ).toMatchObject({ outcome: "pass", verdict: "yes", probability: 1 });
  });

  it("reports an error for an incomplete rule", () => {
    expect(
      evaluateFilterRule(
        {
          ...baseFilter,
          kind: "number",
          numberOperator: "gt",
          numberValue: "",
        },
        row,
        columns,
      ).outcome,
    ).toBe("error");
  });
});
