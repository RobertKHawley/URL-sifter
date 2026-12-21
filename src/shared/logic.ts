import type { LogicEvaluation, LogicExpression, LogicRule } from "./types";

export class LogicError extends Error {
  constructor(message: string, position?: number) {
    super(position === undefined ? message : `${message} at character ${position + 1}.`);
    this.name = "LogicError";
  }
}

export type LogicValueType = "boolean" | "float" | "integer";

type BinaryOperator =
  | "add"
  | "sub"
  | "mul"
  | "div"
  | "lt"
  | "gt"
  | "lte"
  | "gte"
  | "eq"
  | "neq"
  | "and"
  | "or";

type UnaryOperator = "not" | "negate";

type FunctionName =
  | "PASS"
  | "ANY"
  | "ALL"
  | "COUNT"
  | "COUNT_TOTAL"
  | "SUM"
  | "INT_SUM"
  | "INT_TO_FLOAT";

const FUNCTION_NAMES = new Set<FunctionName>([
  "PASS",
  "ANY",
  "ALL",
  "COUNT",
  "COUNT_TOTAL",
  "SUM",
  "INT_SUM",
  "INT_TO_FLOAT",
]);

type LogicNode =
  | { kind: "boolean"; value: boolean; valueType: "boolean"; position: number }
  | {
      kind: "number";
      value: number;
      valueType: "float" | "integer";
      position: number;
    }
  | { kind: "ref"; name: string; valueType: "float"; position: number }
  | {
      kind: "group";
      operand: LogicNode;
      valueType: LogicValueType;
      position: number;
      end: number;
    }
  | {
      kind: "unary";
      operator: UnaryOperator;
      operand: LogicNode;
      valueType: LogicValueType;
      position: number;
    }
  | {
      kind: "binary";
      operator: BinaryOperator;
      left: LogicNode;
      right: LogicNode;
      valueType: LogicValueType;
      position: number;
    }
  | {
      kind: "call";
      name: FunctionName;
      args: LogicNode[];
      valueType: LogicValueType;
      position: number;
      end: number;
    };

export interface LogicBracketInfo {
  start: number;
  end: number;
  kind: "group" | "call";
  type: LogicValueType | null;
  name?: string;
}

export interface LogicAnalysis {
  error: string | null;
  valueType: LogicValueType | null;
  brackets: LogicBracketInfo[];
}

export interface LogicProgram {
  expression: string;
  root: LogicNode;
  refs: string[];
  brackets: LogicBracketInfo[];
}

export interface CompiledLogicExpression {
  id: string;
  program: LogicProgram;
}

export interface LogicRefValue {
  ref: string;
  score: number;
  passed: boolean;
  enabled?: boolean;
}

type Token =
  | {
      type: "number";
      value: number;
      valueType: "float" | "integer";
      position: number;
    }
  | { type: "identifier"; value: string; position: number }
  | { type: "symbol"; value: string; position: number }
  | { type: "eof"; position: number };

const COMPARISON_OPERATORS: Record<string, BinaryOperator> = {
  "<": "lt",
  ">": "gt",
  "<=": "lte",
  ">=": "gte",
  "=": "eq",
  "!=": "neq",
};

const OPERATOR_TEXT: Record<BinaryOperator, string> = {
  add: "+",
  sub: "-",
  mul: "*",
  div: "/",
  lt: "<",
  gt: ">",
  lte: "<=",
  gte: ">=",
  eq: "=",
  neq: "!=",
  and: "AND",
  or: "OR",
};

export function defaultLogicRule(): LogicRule {
  return { expression: "" };
}

export function normalizeLogicRule(rule: Partial<LogicRule> | undefined): LogicRule {
  return {
    expression: typeof rule?.expression === "string" ? rule.expression : "",
  };
}

export function normalizeLogicExpressions(
  expressions: Partial<LogicExpression>[] | undefined,
): LogicExpression[] {
  if (!Array.isArray(expressions)) return [];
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

export function compileLogicExpressions(
  expressions: readonly LogicExpression[],
  allowedRefs: Iterable<string>,
): CompiledLogicExpression[] {
  return expressions.map((expression) => ({
    id: expression.id,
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
      evaluateCompiledLogic(expression.program, refs),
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
  if (!expression.trim()) {
    throw new LogicError("Expression is empty. Enter a boolean expression or delete it.");
  }
  const tokens = tokenize(expression);
  const parser = new Parser(tokens, expression, new Set(allowedRefs));
  const root = parser.parse();
  if (root.valueType !== "boolean") {
    throw new LogicError(
      `Expression must return a boolean, but returns ${typeLabel(root.valueType)}. Add a comparison or use a boolean operator.`,
    );
  }
  return {
    expression: expression.trim(),
    root,
    refs: [...parser.refs],
    brackets: parser.buildBrackets(),
  };
}

export function analyzeLogic(
  expression: string,
  allowedRefs: Iterable<string>,
): LogicAnalysis {
  if (!expression.trim()) {
    return {
      error: "Expression is empty. Enter a boolean expression or delete it.",
      valueType: null,
      brackets: [],
    };
  }
  let tokens: Token[];
  try {
    tokens = tokenize(expression);
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Expression is not valid.",
      valueType: null,
      brackets: [],
    };
  }
  const parser = new Parser(tokens, expression, new Set(allowedRefs));
  try {
    const root = parser.parse();
    if (root.valueType !== "boolean") {
      return {
        error: `Expression must return a boolean, but returns ${typeLabel(root.valueType)}. Add a comparison or use a boolean operator.`,
        valueType: root.valueType,
        brackets: parser.buildBrackets(),
      };
    }
    return { error: null, valueType: root.valueType, brackets: parser.buildBrackets() };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Expression is not valid.",
      valueType: parser.lastRootType,
      brackets: parser.buildBrackets(),
    };
  }
}

export function evaluateLogic(rule: LogicRule, refs: LogicRefValue[]): LogicEvaluation {
  const program = compileLogic(rule.expression, refs.map((item) => item.ref));
  return evaluateCompiledLogic(program, refs);
}

export function enabledChecksPassed(refs: LogicRefValue[]): boolean {
  return refs.filter((item) => item.enabled !== false).every((item) => item.passed);
}

export function evaluateCompiledLogic(
  program: LogicProgram,
  refs: LogicRefValue[],
): LogicEvaluation {
  const values = new Map(refs.map((item) => [item.ref, item]));
  const raw = evaluateNode(program.root, values);
  if (typeof raw !== "boolean") {
    throw new LogicError("Expression did not evaluate to a boolean.");
  }
  return { value: raw, passed: raw };
}

export function validateLogicRule(
  rule: Pick<LogicRule, "expression">,
  allowedRefs: Iterable<string>,
  label = "expression",
): string | null {
  if (!rule.expression.trim()) {
    return `The ${label} is empty. Enter a boolean expression or delete it.`;
  }
  try {
    compileLogic(rule.expression, allowedRefs);
    return null;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : `The ${label} is not valid.`;
    return `The ${label} is invalid: ${message}`;
  }
}

export function formatLogicValue(evaluation: LogicEvaluation): string {
  return evaluation.value ? "true" : "false";
}

function typeLabel(type: LogicValueType): string {
  return type;
}

function evaluateNode(node: LogicNode, refs: Map<string, LogicRefValue>): number | boolean {
  switch (node.kind) {
    case "boolean":
      return node.value;
    case "number":
      return node.value;
    case "ref": {
      const value = refs.get(node.name);
      if (!value) throw new LogicError(`Unknown check reference “${node.name}”.`);
      return value.score;
    }
    case "group":
      return evaluateNode(node.operand, refs);
    case "unary": {
      const operand = evaluateNode(node.operand, refs);
      if (node.operator === "not") {
        if (typeof operand !== "boolean") {
          throw new LogicError("NOT requires a boolean operand.");
        }
        return !operand;
      }
      if (typeof operand !== "number") {
        throw new LogicError("Unary - requires a numeric operand.");
      }
      return -operand;
    }
    case "binary":
      return evaluateBinary(node, refs);
    case "call":
      return evaluateCall(node, refs);
  }
}

function evaluateBinary(
  node: Extract<LogicNode, { kind: "binary" }>,
  refs: Map<string, LogicRefValue>,
): number | boolean {
  switch (node.operator) {
    case "and": {
      const left = asBoolean(evaluateNode(node.left, refs), "AND");
      if (!left) return false;
      return asBoolean(evaluateNode(node.right, refs), "AND");
    }
    case "or": {
      const left = asBoolean(evaluateNode(node.left, refs), "OR");
      if (left) return true;
      return asBoolean(evaluateNode(node.right, refs), "OR");
    }
    case "add":
    case "sub":
    case "mul":
    case "div": {
      const left = asNumber(evaluateNode(node.left, refs), OPERATOR_TEXT[node.operator]);
      const right = asNumber(evaluateNode(node.right, refs), OPERATOR_TEXT[node.operator]);
      switch (node.operator) {
        case "add":
          return left + right;
        case "sub":
          return left - right;
        case "mul":
          return left * right;
        case "div":
          if (right === 0) throw new LogicError("Division by zero.");
          return left / right;
      }
    }
    case "lt":
      return (
        asNumber(evaluateNode(node.left, refs), "<") <
        asNumber(evaluateNode(node.right, refs), "<")
      );
    case "gt":
      return (
        asNumber(evaluateNode(node.left, refs), ">") >
        asNumber(evaluateNode(node.right, refs), ">")
      );
    case "lte":
      return (
        asNumber(evaluateNode(node.left, refs), "<=") <=
        asNumber(evaluateNode(node.right, refs), "<=")
      );
    case "gte":
      return (
        asNumber(evaluateNode(node.left, refs), ">=") >=
        asNumber(evaluateNode(node.right, refs), ">=")
      );
    case "eq":
      return evaluateNode(node.left, refs) === evaluateNode(node.right, refs);
    case "neq":
      return evaluateNode(node.left, refs) !== evaluateNode(node.right, refs);
  }
}

function evaluateCall(
  node: Extract<LogicNode, { kind: "call" }>,
  refs: Map<string, LogicRefValue>,
): number | boolean {
  const passVerdict = (ref: string): boolean => {
    const value = refs.get(ref);
    if (!value) throw new LogicError(`Unknown check reference “${ref}”.`);
    if (value.enabled === false) return true;
    return value.passed;
  };

  if (node.args.length === 0) {
    const enabled = [...refs.values()].filter((item) => item.enabled !== false);
    switch (node.name) {
      case "ANY":
        return enabled.some((item) => item.passed);
      case "ALL":
        return enabled.every((item) => item.passed);
      case "COUNT":
        return enabled.filter((item) => item.passed).length;
      case "COUNT_TOTAL":
        return enabled.length;
      case "SUM":
        return enabled.reduce((total, item) => total + item.score, 0);
      case "PASS":
      case "INT_SUM":
      case "INT_TO_FLOAT":
        break;
    }
  }

  switch (node.name) {
    case "PASS": {
      const arg = node.args[0];
      if (!arg || arg.kind !== "ref") {
        throw new LogicError("PASS expects a check reference such as PASS(f1).");
      }
      return passVerdict(arg.name);
    }
    case "ANY":
      return node.args.some((arg) => asBoolean(evaluateNode(arg, refs), "ANY"));
    case "ALL":
      return node.args.every((arg) => asBoolean(evaluateNode(arg, refs), "ALL"));
    case "COUNT":
      return node.args.filter((arg) => asBoolean(evaluateNode(arg, refs), "COUNT")).length;
    case "COUNT_TOTAL":
      node.args.forEach((arg) => asBoolean(evaluateNode(arg, refs), "COUNT_TOTAL"));
      return node.args.length;
    case "SUM":
      return node.args.reduce(
        (total, arg) => total + asNumber(evaluateNode(arg, refs), "SUM"),
        0,
      );
    case "INT_SUM":
      return node.args.reduce(
        (total, arg) => total + asNumber(evaluateNode(arg, refs), "INT_SUM"),
        0,
      );
    case "INT_TO_FLOAT":
      return asNumber(evaluateNode(node.args[0]!, refs), "INT_TO_FLOAT");
  }
}

function asNumber(value: number | boolean, operator: string): number {
  if (typeof value !== "number") {
    throw new LogicError(`Operator “${operator}” requires numeric operands.`);
  }
  return value;
}

function asBoolean(value: number | boolean, operator: string): boolean {
  if (typeof value !== "boolean") {
    throw new LogicError(`Operator “${operator}” requires boolean operands.`);
  }
  return value;
}

class Parser {
  private index = 0;
  readonly refs = new Set<string>();
  lastRootType: LogicValueType | null = null;
  private readonly bracketInfo = new Map<
    number,
    { kind: "group" | "call"; type: LogicValueType; name?: string }
  >();

  constructor(
    private readonly tokens: Token[],
    private readonly expression: string,
    private readonly allowedRefs: Set<string>,
  ) {}

  parse(): LogicNode {
    const node = this.parseOr();
    this.lastRootType = node.valueType;
    const token = this.peek();
    if (token.type !== "eof") {
      throw new LogicError(`Unexpected “${tokenText(token)}”`, token.position);
    }
    return node;
  }

  buildBrackets(): LogicBracketInfo[] {
    const stack: Token[] = [];
    const pairs: Array<{ start: number; end: number }> = [];
    for (const token of this.tokens) {
      if (token.type !== "symbol") continue;
      if (token.value === "(") {
        stack.push(token);
      } else if (token.value === ")") {
        const open = stack.pop();
        if (open) pairs.push({ start: open.position, end: token.position });
      }
    }
    return pairs
      .sort((left, right) => left.start - right.start || right.end - left.end)
      .map((pair) => {
        const info = this.bracketInfo.get(pair.start);
        return {
          start: pair.start,
          end: pair.end,
          kind: info?.kind ?? "group",
          type: info?.type ?? null,
          ...(info?.name ? { name: info.name } : {}),
        };
      });
  }

  private parseOr(): LogicNode {
    let left = this.parseAnd();
    while (this.peek().type === "identifier" && this.peekValue().toUpperCase() === "OR") {
      const token = this.next();
      const right = this.parseAnd();
      left = makeBinary("or", left, right, token.position);
    }
    return left;
  }

  private parseAnd(): LogicNode {
    let left = this.parseNot();
    while (this.peek().type === "identifier" && this.peekValue().toUpperCase() === "AND") {
      const token = this.next();
      const right = this.parseNot();
      left = makeBinary("and", left, right, token.position);
    }
    return left;
  }

  private parseNot(): LogicNode {
    const token = this.peek();
    if (token.type === "identifier" && token.value.toUpperCase() === "NOT") {
      this.next();
      const operand = this.parseNot();
      if (operand.valueType !== "boolean") {
        throw new LogicError(
          `NOT requires a boolean operand, but found ${typeLabel(operand.valueType)}.`,
          token.position,
        );
      }
      return {
        kind: "unary",
        operator: "not",
        operand,
        valueType: "boolean",
        position: token.position,
      };
    }
    return this.parseComparison();
  }

  private parseComparison(): LogicNode {
    let left = this.parseAdditive();
    while (this.peek().type === "symbol" && COMPARISON_OPERATORS[this.peekValue()]) {
      const token = this.next();
      const operator = COMPARISON_OPERATORS[tokenTextValue(token)!]!;
      const right = this.parseAdditive();
      left = makeBinary(operator, left, right, token.position);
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
        left = makeBinary(value === "+" ? "add" : "sub", left, right, token.position);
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
      if (token.type === "symbol" && (value === "*" || value === "/")) {
        this.next();
        const right = this.parseUnary();
        left = makeBinary(value === "*" ? "mul" : "div", left, right, token.position);
        continue;
      }
      return left;
    }
  }

  private parseUnary(): LogicNode {
    const token = this.peek();
    if (token.type === "symbol" && token.value === "-") {
      this.next();
      const operand = this.parseUnary();
      if (operand.valueType !== "float" && operand.valueType !== "integer") {
        throw new LogicError(
          `Unary - requires a float or integer operand, but found ${typeLabel(operand.valueType)}.`,
          token.position,
        );
      }
      return {
        kind: "unary",
        operator: "negate",
        operand,
        valueType: operand.valueType,
        position: token.position,
      };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): LogicNode {
    const token = this.peek();
    if (token.type === "number") {
      this.next();
      return {
        kind: "number",
        value: token.value,
        valueType: token.valueType,
        position: token.position,
      };
    }
    if (token.type === "identifier") {
      this.next();
      const upper = token.value.toUpperCase();
      if (upper === "TRUE") {
        return {
          kind: "boolean",
          value: true,
          valueType: "boolean",
          position: token.position,
        };
      }
      if (upper === "FALSE") {
        return {
          kind: "boolean",
          value: false,
          valueType: "boolean",
          position: token.position,
        };
      }
      if (FUNCTION_NAMES.has(upper as FunctionName)) {
        return this.parseCall(upper as FunctionName, token);
      }
      if (upper === "AND" || upper === "OR" || upper === "NOT") {
        throw new LogicError(`Missing a value before “${token.value}”`, token.position);
      }
      if (this.peek().type === "symbol" && this.peekValue() === "(") {
        throw new LogicError(`Unknown function “${token.value}”`, token.position);
      }
      if (this.peek().type === "symbol" && this.peekValue() === ".") {
        throw new LogicError(`Unexpected “.” after “${token.value}”`, this.peek().position);
      }
      if (!this.allowedRefs.has(token.value)) {
        throw new LogicError(`Unknown check reference “${token.value}”.`, token.position);
      }
      this.refs.add(token.value);
      return {
        kind: "ref",
        name: token.value,
        valueType: "float",
        position: token.position,
      };
    }
    if (token.type === "symbol" && token.value === "(") {
      this.next();
      const operand = this.parseOr();
      const close = this.expectSymbol(")");
      this.bracketInfo.set(token.position, { kind: "group", type: operand.valueType });
      return {
        kind: "group",
        operand,
        valueType: operand.valueType,
        position: token.position,
        end: close.position,
      };
    }
    throw new LogicError(`Expected a value but found “${tokenText(token)}”`, token.position);
  }

  private parseCall(name: FunctionName, nameToken: Token): LogicNode {
    const open = this.expectSymbol("(");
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
    const close = this.expectSymbol(")");
    const valueType = checkCall(name, args, open.position);
    this.bracketInfo.set(open.position, { kind: "call", type: valueType, name });
    return {
      kind: "call",
      name,
      args,
      valueType,
      position: nameToken.position,
      end: close.position,
    };
  }

  private expectSymbol(symbol: string): Token {
    const token = this.peek();
    if (token.type !== "symbol" || token.value !== symbol) {
      throw new LogicError(`Expected “${symbol}”`, token.position);
    }
    this.next();
    return token;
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
}

function makeBinary(
  operator: BinaryOperator,
  left: LogicNode,
  right: LogicNode,
  position: number,
): LogicNode {
  const text = OPERATOR_TEXT[operator];
  const leftType = left.valueType;
  const rightType = right.valueType;

  switch (operator) {
    case "and":
    case "or": {
      if (leftType !== "boolean" || rightType !== "boolean") {
        throw new LogicError(
          `${text} expects boolean operands, but found ${typeLabel(leftType)} and ${typeLabel(rightType)}.`,
          position,
        );
      }
      return { kind: "binary", operator, left, right, valueType: "boolean", position };
    }
    case "add":
    case "sub": {
      if (leftType === "boolean" || rightType === "boolean") {
        throw new LogicError(
          `${text} expects numeric operands, but found ${typeLabel(leftType)} and ${typeLabel(rightType)}.`,
          position,
        );
      }
      if (leftType !== rightType) {
        throw new LogicError(
          `Cannot use ${text} with ${typeLabel(leftType)} and ${typeLabel(rightType)}. Use INT_TO_FLOAT(...) to convert an integer to a float.`,
          position,
        );
      }
      return { kind: "binary", operator, left, right, valueType: leftType, position };
    }
    case "mul":
    case "div": {
      if (leftType !== "float" || rightType !== "float") {
        const found = `${typeLabel(leftType)} and ${typeLabel(rightType)}`;
        const hint =
          leftType === "integer" || rightType === "integer"
            ? " Convert integers first with INT_TO_FLOAT(...)."
            : "";
        throw new LogicError(
          `${text} expects float operands, but found ${found}.${hint}`,
          position,
        );
      }
      return { kind: "binary", operator, left, right, valueType: "float", position };
    }
    case "lt":
    case "gt": {
      if (leftType === "boolean" || rightType === "boolean") {
        throw new LogicError(
          `${text} expects numeric operands, but found ${typeLabel(leftType)} and ${typeLabel(rightType)}.`,
          position,
        );
      }
      if (leftType !== rightType) {
        throw new LogicError(
          `Cannot compare ${typeLabel(leftType)} and ${typeLabel(rightType)}. Operands must both be float or both be integer.`,
          position,
        );
      }
      return { kind: "binary", operator, left, right, valueType: "boolean", position };
    }
    case "lte":
    case "gte": {
      if (leftType === "float" || rightType === "float") {
        throw new LogicError(
          `Float values only support < and >. Use NOT (a < b) or NOT (a > b) instead of ${text}.`,
          position,
        );
      }
      if (leftType !== "integer" || rightType !== "integer") {
        throw new LogicError(
          `${text} expects integer operands, but found ${typeLabel(leftType)} and ${typeLabel(rightType)}.`,
          position,
        );
      }
      return { kind: "binary", operator, left, right, valueType: "boolean", position };
    }
    case "eq":
    case "neq": {
      if (leftType === "float" || rightType === "float") {
        throw new LogicError(
          `Float values do not support ${text}. Use < or >, optionally with NOT.`,
          position,
        );
      }
      if (leftType !== rightType) {
        throw new LogicError(
          `Cannot compare ${typeLabel(leftType)} and ${typeLabel(rightType)} with ${text}.`,
          position,
        );
      }
      return { kind: "binary", operator, left, right, valueType: "boolean", position };
    }
  }
}

function checkCall(name: FunctionName, args: LogicNode[], position: number): LogicValueType {
  switch (name) {
    case "PASS": {
      if (args.length !== 1) {
        throw new LogicError("PASS expects exactly one check reference, e.g. PASS(f1).", position);
      }
      if (args[0]!.kind !== "ref") {
        throw new LogicError("PASS expects a check reference, e.g. PASS(f1).", position);
      }
      return "boolean";
    }
    case "ANY":
    case "ALL":
    case "COUNT":
    case "COUNT_TOTAL": {
      for (const [index, arg] of args.entries()) {
        if (arg.valueType !== "boolean") {
          throw new LogicError(
            `${name} expects boolean arguments, but argument ${index + 1} is ${typeLabel(arg.valueType)}.`,
            position,
          );
        }
      }
      return name === "ANY" || name === "ALL" ? "boolean" : "integer";
    }
    case "SUM": {
      for (const [index, arg] of args.entries()) {
        if (arg.valueType !== "float") {
          throw new LogicError(
            `SUM expects float arguments, but argument ${index + 1} is ${typeLabel(arg.valueType)}.`,
            position,
          );
        }
      }
      return "float";
    }
    case "INT_SUM": {
      if (args.length === 0) {
        throw new LogicError("INT_SUM requires at least one integer argument.", position);
      }
      for (const [index, arg] of args.entries()) {
        if (arg.valueType !== "integer") {
          throw new LogicError(
            `INT_SUM expects integer arguments, but argument ${index + 1} is ${typeLabel(arg.valueType)}.`,
            position,
          );
        }
      }
      return "integer";
    }
    case "INT_TO_FLOAT": {
      if (args.length !== 1) {
        throw new LogicError("INT_TO_FLOAT expects exactly one integer argument.", position);
      }
      if (args[0]!.valueType !== "integer") {
        throw new LogicError(
          `INT_TO_FLOAT expects an integer argument, but found ${typeLabel(args[0]!.valueType)}.`,
          position,
        );
      }
      return "float";
    }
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

    const number = input.slice(index).match(/^(?:\d+\.\d*|\.\d+|\d+)/);
    if (number) {
      const raw = number[0];
      tokens.push({
        type: "number",
        value: Number(raw),
        valueType: raw.includes(".") ? "float" : "integer",
        position: index,
      });
      index += raw.length;
      continue;
    }

    const identifier = input.slice(index).match(/^[A-Za-z_][A-Za-z0-9_]*/);
    if (identifier) {
      tokens.push({ type: "identifier", value: identifier[0], position: index });
      index += identifier[0].length;
      continue;
    }

    if (input.slice(index, index + 2) === "==") {
      throw new LogicError("Use = for equality, not ==", index);
    }

    const pair = input.slice(index, index + 2);
    if (pair === "<=" || pair === ">=" || pair === "!=") {
      tokens.push({ type: "symbol", value: pair, position: index });
      index += 2;
      continue;
    }

    if ("+-*/(),<>=".includes(char)) {
      tokens.push({ type: "symbol", value: char, position: index });
      index += 1;
      continue;
    }

    if (char === "!") {
      throw new LogicError("Unexpected “!”. Use != for inequality", index);
    }

    throw new LogicError(`Unexpected character “${char}”`, index);
  }

  tokens.push({ type: "eof", position: input.length });
  return tokens;
}

function tokenText(token: Token): string {
  if (token.type === "eof") return "end of expression";
  if (token.type === "number") return String(token.value);
  return token.value;
}

function tokenTextValue(token: Token): string | null {
  return token.type === "symbol" || token.type === "identifier" ? token.value : null;
}
