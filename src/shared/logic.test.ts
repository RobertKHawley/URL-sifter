import { describe, expect, it } from "vitest";
import {
  allExpressionsPassed,
  compileLogic,
  compileLogicExpressions,
  enabledChecksPassed,
  evaluateCompiledLogicExpressions,
  evaluateLogic,
  formatLogicValue,
  LogicError,
  normalizeLogicExpressions,
  validateLogicRule,
} from "./logic";
import type { LogicRefValue } from "./logic";

const refs: LogicRefValue[] = [
  { ref: "f1", score: 0.8, passed: true },
  { ref: "f2", score: 0.4, passed: false },
  { ref: "f3", score: 0.7, passed: true },
];

function run(expression: string, scoreThreshold = 1, values = refs) {
  return evaluateLogic({ expression, scoreThreshold }, values);
}

describe("logic rules", () => {
  it("defaults to requiring every check to pass when the expression is blank", () => {
    expect(run("")).toMatchObject({ kind: "boolean", value: false, passed: false });
    expect(run("", 1, [refs[0], refs[2]])).toMatchObject({ kind: "boolean", passed: true });
  });

  it("treats AND, OR, and NOT as multiply, add, and one-minus", () => {
    expect(run("f1 AND f2")).toMatchObject({ kind: "score", passed: false });
    expect(Number(run("f1 AND f2").value)).toBeCloseTo(0.32);
    expect(Number(run("f1 OR f2").value)).toBeCloseTo(1.2);
    expect(Number(run("NOT f2").value)).toBeCloseTo(0.6);
    expect(Number(run("(f1 AND f2) OR (NOT f2)").value)).toBeCloseTo(0.92);
  });

  it("supports arithmetic equivalents and precedence", () => {
    expect(run("f1 * f2 + f3").value).toBeCloseTo(1.02);
    expect(run("f1 + f2 * f3").value).toBeCloseTo(1.08);
    expect(run("1.0 - (f1 > 0.7)").value).toBeCloseTo(0);
  });

  it("turns floats into booleans with comparisons", () => {
    expect(run("f1 > 0.7")).toMatchObject({ kind: "boolean", value: true, passed: true });
    expect(run("f2 >= 0.7")).toMatchObject({ kind: "boolean", value: false });
    expect(run("(f1 > 0.5) AND (f2 < 0.5)")).toMatchObject({ kind: "score", value: 1 });
    expect(run("(f1 > 0.5) * (f2 < 0.5)", 1).passed).toBe(true);
    expect(run("f1 > 0.7 AND f2 < 0.5")).toMatchObject({ kind: "score", value: 1, passed: true });
    expect(run("f1 > 0.7 AND f2 > 0.5").passed).toBe(false);
    expect(run("f1 + f2 > 1")).toMatchObject({ kind: "boolean", value: true });
  });

  it("counts passed checks and sums scores", () => {
    expect(run("COUNT()")).toMatchObject({ kind: "score", value: 2, passed: true });
    expect(run("COUNT(f1, f2, f3)")).toMatchObject({ kind: "score", value: 2 });
    expect(Number(run("SUM()").value)).toBeCloseTo(1.9);
    expect(run("SUM(f1, f2) >= 1.2")).toMatchObject({ kind: "boolean", value: true });
  });

  it("excludes disabled thresholds from default and aggregate rules", () => {
    const values: LogicRefValue[] = [
      { ref: "f1", score: 0.8, passed: true },
      { ref: "f2", score: 0.4, passed: false, enabled: false },
    ];
    expect(run("", 1, values)).toMatchObject({ kind: "boolean", passed: true });
    expect(run("COUNT()", 1, values)).toMatchObject({ value: 1 });
    expect(Number(run("SUM()", 1, values).value)).toBeCloseTo(0.8);
    expect(Number(run("f2", 1, values).value)).toBeCloseTo(0.4);
    expect(run("COUNT(f2)", 1, values)).toMatchObject({ value: 0 });
  });

  it("keeps enabled checks as a separate gate for expression results", () => {
    expect(enabledChecksPassed([refs[0], refs[2]])).toBe(true);
    expect(enabledChecksPassed([refs[0], refs[1]])).toBe(false);
    expect(enabledChecksPassed([refs[0], { ...refs[1], enabled: false }])).toBe(true);

    const expressionPasses = run("f1 > 0.5");
    expect(expressionPasses.passed).toBe(true);
    expect(enabledChecksPassed([refs[0], refs[2]]) && expressionPasses.passed).toBe(true);
    expect(enabledChecksPassed([refs[0], refs[1]]) && expressionPasses.passed).toBe(false);
  });

  it("accepts score thresholds above one", () => {
    expect(run("SUM()", 1.5)).toMatchObject({ kind: "score", passed: true, threshold: 1.5 });
    expect(Number(run("SUM()", 1.5).value)).toBeCloseTo(1.9);
    expect(run("SUM()", 2).passed).toBe(false);
  });

  it("rejects unknown references and syntax errors", () => {
    expect(() => compileLogic("f4 > 0.5", ["f1"])).toThrow(LogicError);
    expect(() => compileLogic("f1 AND", ["f1"])).toThrow(LogicError);
    expect(() => compileLogic("(f1 + f2", ["f1", "f2"])).toThrow(LogicError);
    expect(validateLogicRule({ expression: "f1 >", scoreThreshold: 1 }, ["f1"])).toContain(
      "Expected a value",
    );
  });

  it("validates score thresholds", () => {
    expect(validateLogicRule({ expression: "", scoreThreshold: 1 }, [])).toBeNull();
    expect(validateLogicRule({ expression: "", scoreThreshold: -1 }, [])).toContain("zero");
    expect(validateLogicRule({ expression: "", scoreThreshold: Number.NaN }, [])).toContain(
      "must be zero",
    );
  });

  it("evaluates every named expression as an additional gate", () => {
    const expressions = [
      { id: "a", name: "High confidence", expression: "f1", scoreThreshold: 0.5 },
      { id: "b", name: "Reject f2", expression: "f2 > 0.5", scoreThreshold: 0 },
    ];
    const compiled = compileLogicExpressions(expressions, ["f1", "f2"]);
    const results = evaluateCompiledLogicExpressions(compiled, refs);
    expect(results.a).toMatchObject({ value: 0.8, passed: true });
    expect(results.b).toMatchObject({ value: false, passed: false });
    expect(allExpressionsPassed(expressions, results)).toBe(false);
    expect(allExpressionsPassed([], {})).toBe(true);
  });

  it("normalizes a legacy single rule into a named expression", () => {
    expect(normalizeLogicExpressions(undefined, { expression: "", scoreThreshold: 1 })).toEqual(
      [],
    );
    expect(
      normalizeLogicExpressions(
        undefined,
        { expression: "f1 > 0.5", scoreThreshold: 1 },
        "legacy",
      ),
    ).toEqual([
      { id: "legacy", name: "Pass rule", expression: "f1 > 0.5", scoreThreshold: 1 },
    ]);
  });

  it("formats boolean and score results", () => {
    expect(formatLogicValue({ kind: "boolean", value: false, passed: false })).toBe("false");
    expect(formatLogicValue({ kind: "score", value: 1.25, passed: true, threshold: 1 })).toBe("1.25");
    expect(formatLogicValue({ kind: "score", value: 2, passed: true, threshold: 1 })).toBe("2");
  });
});
