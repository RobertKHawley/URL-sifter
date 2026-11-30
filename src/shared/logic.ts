import { DEFAULT_SCORE_THRESHOLD } from "./constants";
import type { LogicEvaluation, LogicExpression, LogicRule } from "./types";

export class LogicError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LogicError";
  }
}

type BinaryOperator = "add" | "sub" | "mul" | "lt" | "gt" | "lte" | "gte" | "eq" | "neq";

type LogicNode =
  | { kind: "number"; value: number }
  | { kind: "boolean"; value: boolean }
  | { kind: "ref"; name: string }
  | { kind: "unary"; operator: "not"; operand: LogicNode }
  | { kind: "binary"; operator: BinaryOperator; left: LogicNode; right: LogicNode }
  | { kind: "call"; name: "COUNT" | "SUM"; args: LogicNode[] };

export interface LogicProgram {
  expression: string;
  root: LogicNode | null;
  refs: string[];
}

export interface CompiledLogicExpression {
  id: string;
  program: LogicProgram;
  scoreThreshold: number;
}

export interface LogicRefValue {
  ref: string;
  score: number;
  passed: boolean;
  enabled?: boolean;
}

type Token =
  | { type: "number"; value: number; position: number }
  | { type: "identifier"; value: string; position: number }
  | { type: "symbol"; value: string; position: number }
  | { type: "eof"; position: number };

const COMPARISONS: Record<string, BinaryOperator> = {
  "<": "lt",
  ">": "gt",
  "<=": "lte",
  ">=": "gte",
  "=": "eq",
  "==": "eq",
  "!=": "neq",
};

export function defaultLogicRule(): LogicRule {
  return { expression: "", scoreThreshold: DEFAULT_SCORE_THRESHOLD };
}

export function normalizeLogicRule(rule: Partial<LogicRule> | undefined): LogicRule {
  return {
    expression: typeof rule?.expression === "string" ? rule.expression : "",
    scoreThreshold:
      typeof rule?.scoreThreshold === "number" && Number.isFinite(rule.scoreThreshold)
        ? rule.scoreThreshold
        : DEFAULT_SCORE_THRESHOLD,
  };
}

export function normalizeLogicExpressions(
  expressions: Partial<LogicExpression>[] | undefined,
  legacyRule?: Partial<LogicRule>,
  legacyId = "expr_legacy",
): LogicExpression[] {
  if (Array.isArray(expressions)) {
    return expressions.map((expression, index) => ({
      id:
        typeof expression.id === "string" && expression.id.length > 0
          ? expression.id
          : `expr_${index + 1}`,
      name:
        typeof expression.name === "string" && expression.name.trim().length > 0
          ? expression.name
          : `Expression ${index + 1}`,
      ...normalizeLogicRule(expression),
    }));
  }

  const rule = normalizeLogicRule(legacyRule);
  if (!rule.expression.trim()) return [];
  return [{ id: legacyId, name: "Pass rule", ...rule }];
}

export function compileLogicExpressions(
  expressions: readonly LogicExpression[],
  allowedRefs: Iterable<string>,
): CompiledLogicExpression[] {
  return expressions.map((expression) => ({
    id: expression.id,
    scoreThreshold: expression.scoreThreshold,
    program: compileLogic(expression.expression, allowedRefs),
  }));
}

export function evaluateCompiledLogicExpressions(
  expressions: readonly CompiledLogicExpression[],
  refs: LogicRefValue[],
): Record<string, LogicEvaluation> {
  return Object.fromEntries(
    expressions.map((expression) => [
      expression.id,
      evaluateCompiledLogic(expression.program, refs, expression.scoreThreshold),
    ]),
  );
}

export function allExpressionsPassed(
  expressions: readonly LogicExpression[],
  results: Record<string, LogicEvaluation> | undefined,
  legacyRule?: LogicEvaluation,
): boolean {
  if (expressions.length === 0) return legacyRule ? legacyRule.passed : true;
  return expressions.every((expression) => results?.[expression.id]?.passed === true);
}

export function compileLogic(expression: string, allowedRefs: Iterable<string>): LogicProgram {
  const trimmed = expression.trim();
  if (!trimmed) return { expression: "", root: null, refs: [] };

  const allowed = new Set(allowedRefs);
  const parser = new Parser(tokenize(trimmed), trimmed);
  const root = parser.parse();
  const refs = new Set<string>();
  collectRefs(root, refs);
  for (const ref of refs) {
    if (!allowed.has(ref)) throw new LogicError(`Unknown check reference “${ref}”.`);
  }
  return { expression: trimmed, root, refs: [...refs] };
}

export function evaluateLogic(
  rule: LogicRule,
  refs: LogicRefValue[],
): LogicEvaluation {
  const program = compileLogic(rule.expression, refs.map((item) => item.ref));
  return evaluateCompiledLogic(program, refs, rule.scoreThreshold);
}

export function enabledChecksPassed(refs: LogicRefValue[]): boolean {
  return refs.filter((item) => item.enabled !== false).every((item) => item.passed);
}

export function evaluateCompiledLogic(
  program: LogicProgram,
  refs: LogicRefValue[],
  scoreThreshold: number,
): LogicEvaluation {
  const values = new Map(refs.map((item) => [item.ref, item]));
  if (!program.root) {
    const passed = enabledChecksPassed(refs);
    return { kind: "boolean", value: passed, passed };
  }

  const raw = evaluateNode(program.root, values);
  if (typeof raw === "boolean") {
    return { kind: "boolean", value: raw, passed: raw };
  }
  const threshold = Number.isFinite(scoreThreshold) ? scoreThreshold : DEFAULT_SCORE_THRESHOLD;
  return {
    kind: "score",
    value: raw,
    passed: raw >= threshold,
    threshold,
  };
}

export function validateLogicRule(
  rule: LogicRule,
  allowedRefs: Iterable<string>,
  label = "expression",
): string | null {
  if (!Number.isFinite(rule.scoreThreshold) || rule.scoreThreshold < 0) {
    return `The ${label} score threshold must be zero or greater.`;
  }
  if (rule.scoreThreshold > 10_000) {
    return `The ${label} score threshold is unreasonably high.`;
  }
  try {
    compileLogic(rule.expression, allowedRefs);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : `The ${label} is not valid.`;
  }
}

export function formatLogicValue(evaluation: LogicEvaluation): string {
  if (evaluation.kind === "boolean") return evaluation.value ? "true" : "false";
  return typeof evaluation.value === "number"
    ? formatScore(evaluation.value)
    : String(evaluation.value);
}

export function formatScore(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return Number.isInteger(value) ? String(value) : value.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
}

function evaluateNode(node: LogicNode, refs: Map<string, LogicRefValue>): number | boolean {
  switch (node.kind) {
    case "number":
      return node.value;
    case "boolean":
      return node.value;
    case "ref": {
      const value = refs.get(node.name);
      if (!value) throw new LogicError(`Unknown check reference “${node.name}”.`);
      return value.score;
    }
    case "unary":
      return 1 - asNumber(evaluateNode(node.operand, refs));
    case "call":
      return evaluateCall(node, refs);
    case "binary": {
      const left = evaluateNode(node.left, refs);
      const right = evaluateNode(node.right, refs);
      switch (node.operator) {
        case "add":
          return asNumber(left) + asNumber(right);
        case "sub":
          return asNumber(left) - asNumber(right);
        case "mul":
          return asNumber(left) * asNumber(right);
        case "lt":
          return asNumber(left) < asNumber(right);
        case "gt":
          return asNumber(left) > asNumber(right);
        case "lte":
          return asNumber(left) <= asNumber(right);
        case "gte":
          return asNumber(left) >= asNumber(right);
        case "eq":
          return asNumber(left) === asNumber(right);
        case "neq":
          return asNumber(left) !== asNumber(right);
      }
    }
  }
}

function evaluateCall(node: Extract<LogicNode, { kind: "call" }>, refs: Map<string, LogicRefValue>): number {
  if (node.args.length === 0) {
    const all = [...refs.values()].filter((item) => item.enabled !== false);
    return node.name === "SUM"
      ? all.reduce((total, item) => total + item.score, 0)
      : all.filter((item) => item.passed).length;
  }

  let total = 0;
  for (const arg of node.args) {
    if (node.name === "SUM") {
      total += asNumber(evaluateNode(arg, refs));
      continue;
    }
    if (arg.kind === "ref") {
      const value = refs.get(arg.name);
      if (!value) throw new LogicError(`Unknown check reference “${arg.name}”.`);
      if (value.passed) total += 1;
      continue;
    }
    const value = evaluateNode(arg, refs);
    if (value === true || (typeof value === "number" && value >= 1)) total += 1;
  }
  return total;
}

function asNumber(value: number | boolean): number {
  return typeof value === "boolean" ? (value ? 1 : 0) : value;
}

function collectRefs(node: LogicNode, refs: Set<string>): void {
  switch (node.kind) {
    case "ref":
      refs.add(node.name);
      return;
    case "unary":
      collectRefs(node.operand, refs);
      return;
    case "call":
      node.args.forEach((arg) => collectRefs(arg, refs));
      return;
    case "binary":
      collectRefs(node.left, refs);
      collectRefs(node.right, refs);
      return;
    default:
      return;
  }
}

class Parser {
  private index = 0;

  constructor(
    private readonly tokens: Token[],
    private readonly expression: string,
  ) {}

  parse(): LogicNode {
    const node = this.parseOr();
    const token = this.peek();
    if (token.type !== "eof") {
      throw this.error(`Unexpected “${tokenText(token)}”`, token.position);
    }
    return node;
  }

  private parseOr(): LogicNode {
    let left = this.parseAnd();
    while (this.peek().type === "identifier" && this.peekValue().toUpperCase() === "OR") {
      this.next();
      const right = this.parseAnd();
      left = { kind: "binary", operator: "add", left, right };
    }
    return left;
  }

  private parseAnd(): LogicNode {
    let left = this.parseComparison();
    while (this.peek().type === "identifier" && this.peekValue().toUpperCase() === "AND") {
      this.next();
      const right = this.parseComparison();
      left = { kind: "binary", operator: "mul", left, right };
    }
    return left;
  }

  private parseComparison(): LogicNode {
    let left = this.parseAdditive();
    while (this.peek().type === "symbol" && COMPARISONS[this.peekValue()]) {
      const operator = COMPARISONS[this.nextValue()];
      const right = this.parseAdditive();
      left = { kind: "binary", operator, left, right };
    }
    return left;
  }

  private parseAdditive(): LogicNode {
    let left = this.parseMultiplicative();
    while (true) {
      const token = this.peek();
      const value = this.peekValue();
      if (token.type === "symbol" && (value === "+" || value === "-")) {
        this.next();
        const right = this.parseMultiplicative();
        left = { kind: "binary", operator: value === "+" ? "add" : "sub", left, right };
        continue;
      }
      return left;
    }
  }

  private parseMultiplicative(): LogicNode {
    let left = this.parseUnary();
    while (true) {
      const token = this.peek();
      const value = this.peekValue();
      if (token.type === "symbol" && value === "*") {
        this.next();
        const right = this.parseUnary();
        left = { kind: "binary", operator: "mul", left, right };
        continue;
      }
      return left;
    }
  }

  private parseUnary(): LogicNode {
    const token = this.peek();
    if (token.type === "identifier" && token.value.toUpperCase() === "NOT") {
      this.next();
      return { kind: "unary", operator: "not", operand: this.parseUnary() };
    }
    if (token.type === "symbol" && token.value === "+") {
      this.next();
      return this.parseUnary();
    }
    return this.parsePrimary();
  }

  private parsePrimary(): LogicNode {
    const token = this.peek();
    if (token.type === "number") {
      this.next();
      return { kind: "number", value: token.value };
    }
    if (token.type === "identifier") {
      this.next();
      const upper = token.value.toUpperCase();
      if (upper === "TRUE") return { kind: "boolean", value: true };
      if (upper === "FALSE") return { kind: "boolean", value: false };
      if (upper === "COUNT" || upper === "SUM") {
        return this.parseCall(upper);
      }
      if (upper === "AND" || upper === "OR" || upper === "NOT") {
        throw this.error(`Missing a value before “${token.value}”`, token.position);
      }
      return { kind: "ref", name: token.value };
    }
    if (token.type === "symbol" && token.value === "(") {
      this.next();
      const node = this.parseOr();
      this.expectSymbol(")");
      return node;
    }
    throw this.error(`Expected a value but found “${tokenText(token)}”`, token.position);
  }

  private parseCall(name: "COUNT" | "SUM"): LogicNode {
    this.expectSymbol("(");
    const args: LogicNode[] = [];
    if (!(this.peek().type === "symbol" && this.peekValue() === ")")) {
      while (true) {
        args.push(this.parseOr());
        if (this.peek().type === "symbol" && this.peekValue() === ",") {
          this.next();
          continue;
        }
        break;
      }
    }
    this.expectSymbol(")");
    return { kind: "call", name, args };
  }

  private expectSymbol(symbol: string): void {
    const token = this.peek();
    if (token.type !== "symbol" || token.value !== symbol) {
      throw this.error(`Expected “${symbol}”`, token.position);
    }
    this.next();
  }

  private peek(): Token {
    return this.tokens[this.index] ?? { type: "eof", position: this.expression.length };
  }

  private peekValue(): string {
    const token = this.peek();
    return token.type === "identifier" || token.type === "symbol" ? token.value : "";
  }

  private next(): Token {
    const token = this.peek();
    this.index += 1;
    return token;
  }

  private nextValue(): string {
    const token = this.next();
    return token.type === "symbol" || token.type === "identifier" ? token.value : "";
  }

  private error(message: string, position: number): LogicError {
    return new LogicError(`${message} at character ${position + 1}.`);
  }
}

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;

  while (index < input.length) {
    const char = input[index]!;
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }

    const number = input.slice(index).match(/^(?:\d+\.?\d*|\.\d+)/);
    if (number) {
      tokens.push({ type: "number", value: Number(number[0]), position: index });
      index += number[0].length;
      continue;
    }

    const identifier = input.slice(index).match(/^[A-Za-z_][A-Za-z0-9_]*/);
    if (identifier) {
      tokens.push({ type: "identifier", value: identifier[0], position: index });
      index += identifier[0].length;
      continue;
    }

    const pair = input.slice(index, index + 2);
    if (pair === "<=" || pair === ">=" || pair === "==" || pair === "!=") {
      tokens.push({ type: "symbol", value: pair, position: index });
      index += 2;
      continue;
    }

    if ("+-*(),<>=!".includes(char)) {
      tokens.push({ type: "symbol", value: char, position: index });
      index += 1;
      continue;
    }

    throw new LogicError(`Unexpected character “${char}” at character ${index + 1}.`);
  }

  tokens.push({ type: "eof", position: input.length });
  return tokens;
}

function tokenText(token: Token): string {
  if (token.type === "eof") return "end of expression";
  if (token.type === "number") return String(token.value);
  return token.value;
}
