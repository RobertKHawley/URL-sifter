import { describe, expect, it } from "vitest";
import {
  allExpressionsPassed,
  analyzeLogic,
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
  { ref: "f1", score: 0.8, passed: true, enabled: true },
  { ref: "f2", score: 0.4, passed: false, enabled: true },
  { ref: "f3", score: 0.7, passed: true, enabled: true },
];

function run(expression: string, values = refs) {
  return evaluateLogic({ expression }, values);
}

describe("logic expressions", () => {
  it("rejects blank expressions and requires a boolean result", () => {
    expect(() => compileLogic("", ["f1"])).toThrow(/empty/i);
    expect(validateLogicRule({ expression: "" }, ["f1"])).toMatch(/empty/i);
    expect(() => compileLogic("f1", ["f1"])).toThrow(/must return a boolean/i);
    expect(() => compileLogic("COUNT()", ["f1"])).toThrow(/must return a boolean/i);
    expect(validateLogicRule({ expression: "f1" }, ["f1"])).toMatch(
      /must return a boolean/i,
    );
  });

  it("keeps booleans, floats, and integers strictly typed", () => {
    expect(() => compileLogic("f1 AND PASS(f2)", ["f1", "f2"])).toThrow(/boolean/i);
    expect(() => compileLogic("PASS(f1) = 1", ["f1"])).toThrow(
      /Cannot compare boolean and integer/i,
    );
    expect(() => compileLogic("f1 + 1 > 1", ["f1"])).toThrow(/float and integer/i);
    expect(() => compileLogic("f1 * 2 > 1", ["f1"])).toThrow(/float operands/i);
    expect(() => compileLogic("COUNT() * 2.0 > 1.0", ["f1"])).toThrow(/float operands/i);
    expect(() => compileLogic("COUNT() + 1.0 > 1.0", ["f1"])).toThrow(
      /integer and float|float and integer/i,
    );
    expect(() => compileLogic("f1 = 0.5", ["f1"])).toThrow(/do not support =/i);
    expect(() => compileLogic("f1 != 0.5", ["f1"])).toThrow(/do not support !=/i);
    expect(() => compileLogic("f1 <= 0.5", ["f1"])).toThrow(/only support < and >/i);
    expect(() => compileLogic("f1 >= 0.5", ["f1"])).toThrow(/only support < and >/i);
    expect(() => compileLogic("PASS(f1) > TRUE", ["f1"])).toThrow(/numeric/i);
    expect(() => compileLogic("PASS(f1) + PASS(f2)", ["f1", "f2"])).toThrow(
      /numeric/i,
    );
    expect(() => compileLogic("-PASS(f1) = FALSE", ["f1"])).toThrow(/float or integer/i);
  });

  it("uses decimal literals for floats and integer literals for integers", () => {
    expect(run("f1 > 0.7")).toMatchObject({ value: true, passed: true });
    expect(() => compileLogic("f1 > 1", ["f1"])).toThrow(/float and integer/i);
    expect(run("f1 > 1.0")).toMatchObject({ value: false });
    expect(run("INT_TO_FLOAT(1) > f1")).toMatchObject({ value: true });
    expect(run("1 < 2")).toMatchObject({ value: true });
    expect(run("2 = 2 AND 2 != 3")).toMatchObject({ value: true });
  });

  it("supports float arithmetic and comparisons with standard precedence", () => {
    expect(run("f1 + f2 > 1.0")).toMatchObject({ value: true });
    expect(run("f1 + f2 * 2.0 > 1.5")).toMatchObject({ value: true });
    expect(run("(f1 + f2) * 2.0 > 2.0")).toMatchObject({ value: true });
    expect(run("f1 - f2 - 0.1 > 0.2")).toMatchObject({ value: true });
    expect(run("f1 / 2.0 > 0.3")).toMatchObject({ value: true });
    expect(run("NOT (f1 < 0.7)")).toMatchObject({ value: true });
    expect(run("NOT f1 < 0.7")).toMatchObject({ value: true });
  });

  it("supports unary minus for floats and integers", () => {
    expect(run("(-f1) < 0.0")).toMatchObject({ value: true });
    expect(run("-1 < 0")).toMatchObject({ value: true });
    expect(run("0 - 2 < -1")).toMatchObject({ value: true });
    expect(run("--2 = 2")).toMatchObject({ value: true });
  });

  it("supports integer arithmetic and comparisons", () => {
    expect(run("COUNT() >= 2 AND COUNT_TOTAL() = 3")).toMatchObject({ value: true });
    expect(run("(COUNT() + 1) > 2")).toMatchObject({ value: true });
    expect(run("COUNT() - 1 <= 1")).toMatchObject({ value: true });
    expect(run("COUNT() = 2")).toMatchObject({ value: true });
    expect(run("COUNT() != 2")).toMatchObject({ value: false });
    expect(() => compileLogic("COUNT() * 2 = 4", ["f1"])).toThrow(/float operands|numeric/i);
    expect(() => compileLogic("f1 <= 1.0", ["f1"])).toThrow(/only support < and >/i);
  });

  it("evaluates chained comparisons left-to-right", () => {
    expect(() => compileLogic("0.0 < f1 < 1.0", ["f1"])).toThrow(/numeric/i);
    expect(() => compileLogic("0 < COUNT() < 3", ["f1"])).toThrow(/numeric/i);
    expect(run("PASS(f1) = PASS(f3) = TRUE")).toMatchObject({ value: true });
    expect(run("PASS(f1) = PASS(f2) = TRUE")).toMatchObject({ value: false });
  });

  it("evaluates NOT, AND, and OR with Python-style precedence", () => {
    expect(run("NOT f1 > 0.7")).toMatchObject({ value: false });
    expect(run("NOT (f1 < 0.7)")).toMatchObject({ value: true });
    expect(run("NOT PASS(f2) AND PASS(f1)")).toMatchObject({ value: true });
    expect(run("PASS(f1) OR PASS(f2) AND FALSE")).toMatchObject({ value: true });
    expect(run("(PASS(f1) OR PASS(f2)) AND FALSE")).toMatchObject({ value: false });
    expect(run("PASS(f1) = PASS(f3) AND PASS(f2)")).toMatchObject({ value: false });
    expect(run("NOT PASS(f1) = PASS(f3)")).toMatchObject({ value: false });
    expect(run("PASS(f1) != PASS(f2)")).toMatchObject({ value: true });
  });

  it("supports boolean equality chains left-to-right", () => {
    expect(run("PASS(f1) = PASS(f3) = TRUE")).toMatchObject({ value: true });
    expect(run("TRUE = TRUE = TRUE")).toMatchObject({ value: true });
  });

  it("supports zero-argument aggregates over threshold-enabled checks", () => {
    expect(run("ANY()")).toMatchObject({ value: true });
    expect(run("ALL()")).toMatchObject({ value: false });
    expect(run("COUNT() = 2")).toMatchObject({ value: true });
    expect(run("COUNT_TOTAL() = 3")).toMatchObject({ value: true });
    expect(run("SUM() > 1.5")).toMatchObject({ value: true });

    const disabled: LogicRefValue[] = [
      { ref: "f1", score: 0.8, passed: true, enabled: true },
      { ref: "f2", score: 0.4, passed: false, enabled: false },
    ];
    expect(run("COUNT() = 1", disabled)).toMatchObject({ value: true });
    expect(run("COUNT_TOTAL() = 1", disabled)).toMatchObject({ value: true });
    expect(run("PASS(f2)", disabled)).toMatchObject({ value: true });
    expect(run("ANY()", disabled)).toMatchObject({ value: true });
    expect(run("ALL()", disabled)).toMatchObject({ value: true });
    expect(run("SUM() > 0.79 AND SUM() < 0.81", disabled)).toMatchObject({ value: true });
    expect(run("SUM(f2) > 0.39 AND SUM(f2) < 0.41", disabled)).toMatchObject({
      value: true,
    });
  });

  it("supports explicit aggregate and conversion functions", () => {
    expect(run("ANY(PASS(f2), PASS(f1))")).toMatchObject({ value: true });
    expect(run("ALL(PASS(f1), PASS(f3))")).toMatchObject({ value: true });
    expect(run("ALL(PASS(f1), PASS(f2))")).toMatchObject({ value: false });
    expect(run("COUNT(TRUE, FALSE, TRUE) = 2")).toMatchObject({ value: true });
    expect(run("COUNT_TOTAL(TRUE, FALSE, TRUE) = 3")).toMatchObject({ value: true });
    expect(run("SUM(f1, f2) > 1.1")).toMatchObject({ value: true });
    expect(run("INT_SUM(1, 2, COUNT(TRUE)) = 4")).toMatchObject({ value: true });
    expect(run("INT_TO_FLOAT(COUNT()) > 1.5")).toMatchObject({ value: true });
    expect(run("COUNT(PASS(f1)) = 1")).toMatchObject({ value: true });
    expect(run("COUNT(PASS(f2)) = 0")).toMatchObject({ value: true });
    expect(run("INT_SUM(COUNT(TRUE), COUNT(FALSE)) = 1")).toMatchObject({ value: true });
  });

  it("validates function argument types and arity", () => {
    expect(() => compileLogic("INT_SUM() = 0", ["f1"])).toThrow(/at least one/i);
    expect(() => compileLogic("INT_SUM(f1) = 0", ["f1"])).toThrow(/integer arguments/i);
    expect(() => compileLogic("SUM(1) > 0.0", ["f1"])).toThrow(/float arguments/i);
    expect(() => compileLogic("SUM(COUNT()) > 0.0", ["f1"])).toThrow(/float arguments/i);
    expect(() => compileLogic("ANY(f1)", ["f1"])).toThrow(/boolean arguments/i);
    expect(() => compileLogic("COUNT(1) = 1", ["f1"])).toThrow(/boolean arguments/i);
    expect(() => compileLogic("PASS(f1 > 0.5)", ["f1"])).toThrow(
      /check reference/i,
    );
    expect(() => compileLogic("PASS(f1, f2)", ["f1", "f2"])).toThrow(
      /exactly one/i,
    );
    expect(() => compileLogic("INT_TO_FLOAT() > 0.0", ["f1"])).toThrow(
      /exactly one/i,
    );
    expect(() => compileLogic("INT_TO_FLOAT(f1) > 0.0", ["f1"])).toThrow(
      /integer argument/i,
    );
    expect(() => compileLogic("UNKNOWN()", ["f1"])).toThrow(/Unknown function/i);
    expect(() => compileLogic("f9 > 0.5", ["f1"])).toThrow(/Unknown check reference/i);
  });

  it("reports division by zero as an evaluation error", () => {
    expect(() => run("f1 / 0.0 > 0.0")).toThrow(LogicError);
    expect(() => run("f1 / 0.0 > 0.0")).toThrow(/Division by zero/);
    expect(run("FALSE AND (f1 / 0.0 > 0.0)")).toMatchObject({ value: false });
    expect(run("TRUE OR (f1 / 0.0 > 0.0)")).toMatchObject({ value: true });
  });

  it("rejects unsupported syntax clearly", () => {
    expect(() => compileLogic("f1 == 0.5", ["f1"])).toThrow(/Use = for equality/);
    expect(() => compileLogic("f1 IS TRUE", ["f1"])).toThrow(/Unexpected/i);
    expect(() => compileLogic("+f1 > 0.5", ["f1"])).toThrow(/Expected a value/i);
    expect(() => compileLogic("NOT", ["f1"])).toThrow(/Expected a value/i);
    expect(() => compileLogic("f1 AND", ["f1"])).toThrow(/Expected a value/i);
    expect(() => compileLogic("(f1 + f2 > 0.5", ["f1", "f2"])).toThrow(/Expected “\)”/i);
    expect(() => compileLogic("f1 NOT = TRUE", ["f1"])).toThrow();
    expect(() => compileLogic("x NOT = y", ["f1"])).toThrow(/Unknown check reference|Unexpected/i);
  });

  it("annotates bracket pairs and function calls with inferred types", () => {
    const analysis = analyzeLogic(
      "((f1 + 0.5) > 0.7) AND (COUNT(PASS(f2)) > 1) AND (SUM(f1) > 0.5)",
      ["f1", "f2"],
    );
    expect(analysis.error).toBeNull();
    expect(analysis.valueType).toBe("boolean");
    const byText = analysis.brackets.map((bracket) => ({
      text: "(...)" + bracket.start,
      type: bracket.type,
      kind: bracket.kind,
      name: bracket.name,
    }));
    expect(byText).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "integer", kind: "call", name: "COUNT" }),
        expect.objectContaining({ type: "boolean", kind: "call", name: "PASS" }),
        expect.objectContaining({ type: "float", kind: "call", name: "SUM" }),
      ]),
    );
    expect(analysis.brackets.every((bracket) => bracket.type !== null)).toBe(true);
  });

  it("reports partial bracket information on invalid expressions", () => {
    const analysis = analyzeLogic("((f1 + 0.5) AND f2)", ["f1", "f2"]);
    expect(analysis.error).toMatch(/boolean/i);
    expect(analysis.brackets.some((bracket) => bracket.type === "float")).toBe(true);
  });
});

describe("logic aggregation helpers", () => {
  it("keeps enabled checks as a separate gate", () => {
    expect(enabledChecksPassed([refs[0], refs[2]])).toBe(true);
    expect(enabledChecksPassed([refs[0], refs[1]])).toBe(false);
    expect(enabledChecksPassed([refs[0], { ...refs[1], enabled: false }])).toBe(true);
  });

  it("evaluates every named expression as an additional gate", () => {
    const expressions = [
      { id: "a", name: "High confidence", expression: "f1 > 0.5" },
      { id: "b", name: "Reject f2", expression: "PASS(f2)" },
    ];
    const compiled = compileLogicExpressions(expressions, ["f1", "f2"]);
    const results = evaluateCompiledLogicExpressions(compiled, refs);
    expect(results.a).toMatchObject({ value: true, passed: true });
    expect(results.b).toMatchObject({ value: false, passed: false });
    expect(formatLogicValue(results.a!)).toBe("true");
    expect(allExpressionsPassed(expressions, results)).toBe(false);
    expect(allExpressionsPassed([], {})).toBe(true);
  });

  it("normalizes named expressions without threshold fields", () => {
    expect(
      normalizeLogicExpressions([
        { id: "a", name: "Gate", expression: "PASS(f1)" },
        { name: "Second" },
      ]),
    ).toEqual([
      { id: "a", name: "Gate", expression: "PASS(f1)" },
      { id: "expr_2", name: "Second", expression: "" },
    ]);
  });
});
