import type {
  CandidateSummary,
  Check,
  ContextEntry,
  Filter,
  TargetSpec,
} from "./types";
import type { JevQuestions, NoulQuestion } from "./jev";
import { withResolvedQuestionContext } from "./context";
import { isJevFilter } from "./filterRule";

export interface FilterQuestionPlan {
  state: unknown;
  questions: JevQuestions;
  keyToFilter: Record<string, Filter>;
}

export function buildFilterQuestionPlan(
  allFilters: Filter[],
  columns: string[],
  row: string[],
): FilterQuestionPlan {
  const filters = allFilters.filter(isJevFilter);
  const rowObject = Object.fromEntries(columns.map((column, index) => [column, row[index] ?? ""]));
  const includeWholeRow = filters.some((filter) => filter.columnIndex < 0);
  const referencedColumns = [...new Set(filters.map((filter) => filter.columnIndex).filter((index) => index >= 0))];
  const filterState = includeWholeRow
    ? rowObject
    : Object.fromEntries(
        referencedColumns.map((index) => [columns[index] ?? `Column ${index + 1}`, row[index] ?? ""]),
      );

  const questions: JevQuestions = {};
  const keyToFilter: Record<string, Filter> = {};

  filters.forEach((filter, index) => {
    const key = `filter_${index}`;
    const field = columns[filter.columnIndex];
    const context = filter.context?.trim();
    const instructions =
      context || (filter.columnIndex >= 0 && field)
        ? {
            question: filter.question,
            ...(filter.columnIndex >= 0 && field ? { field } : {}),
            ...(context ? { context } : {}),
          }
        : filter.question;

    const question: NoulQuestion = {
      type: "noul",
      instructions,
    };
    if (filter.trueCriteria.trim() && filter.falseCriteria.trim()) {
      question.criteria = {
        true: filter.trueCriteria.trim(),
        false: filter.falseCriteria.trim(),
      };
    }
    questions[key] = question;
    keyToFilter[key] = filter;
  });

  return {
    state: { row: filterState },
    questions,
    keyToFilter,
  };
}

export interface CheckQuestionPlan {
  state: unknown;
  questions: JevQuestions;
  keyToCheck: Record<string, Check>;
}

export interface PageErrorQuestionPlan {
  state: unknown;
  questions: JevQuestions;
  key: string;
}

export function buildPageErrorQuestionPlan(
  page: { title: string; url: string },
  text: string,
): PageErrorQuestionPlan {
  const key = "page_error";
  return {
    state: {
      page: { title: page.title, url: page.url },
      text,
    },
    questions: {
      [key]: {
        type: "noul",
        instructions: "Does the page claim there was an error?",
        criteria: {
          true: "The page itself states or clearly indicates that an error occurred, the request failed, or the requested content is unavailable, such as an error message, server error, page not found, or removed listing.",
          false:
            "The page shows ordinary content without claiming that an error occurred. Mentions of errors in articles, documentation, or unrelated content do not count.",
        },
      },
    },
    key,
  };
}

export interface ResolvedCheckGroup {
  targetKey: string;
  context: string;
  checks: Check[];
}

/**
 * Group page checks by the extracted text they judge and their effective
 * context. Identical pairs share one Jev request; different groups can run in
 * parallel.
 */
export function groupChecksByPageContext(
  checks: Check[],
  texts: Record<string, string>,
  contexts: ContextEntry[],
): ResolvedCheckGroup[] {
  const groups = new Map<string, ResolvedCheckGroup>();
  for (const check of checks) {
    const targetKey = texts[check.targetId] !== undefined ? check.targetId : "page";
    const resolved = withResolvedQuestionContext(check, contexts);
    const key = `${targetKey}\u0000${resolved.context}`;
    const group = groups.get(key) ?? {
      targetKey,
      context: resolved.context,
      checks: [],
    };
    group.checks.push(resolved);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function buildCheckQuestionPlan(
  checks: Check[],
  target: { name: string; description: string },
  page: { title: string; url: string },
  text: string,
): CheckQuestionPlan {
  const questions: JevQuestions = {};
  const keyToCheck: Record<string, Check> = {};

  checks.forEach((check, index) => {
    const key = `check_${index}`;
    const context = check.context?.trim();
    const question: NoulQuestion = {
      type: "noul",
      instructions: context
        ? { question: check.question, context }
        : check.question,
    };
    if (check.trueCriteria.trim() && check.falseCriteria.trim()) {
      question.criteria = {
        true: check.trueCriteria.trim(),
        false: check.falseCriteria.trim(),
      };
    }
    questions[key] = question;
    keyToCheck[key] = check;
  });

  return {
    state: {
      page: { title: page.title, url: page.url },
      target: { name: target.name, description: target.description },
      text,
    },
    questions,
    keyToCheck,
  };
}

export interface SelectorQuestionPlan {
  state: unknown;
  questions: JevQuestions;
  choiceKeys: Record<string, string>;
  existsKeys: Record<string, string>;
  targetByIndex: TargetSpec[];
}

export function buildSelectorQuestionPlan(
  targets: TargetSpec[],
  candidates: CandidateSummary[],
  page: { title: string; url: string },
): SelectorQuestionPlan {
  const choiceKeys: Record<string, string> = {};
  const existsKeys: Record<string, string> = {};
  const questions: JevQuestions = {};
  const choiceCriteria = Object.fromEntries(candidates.map((candidate) => [candidate.id, null]));

  targets.forEach((target, index) => {
    const choiceKey = `target_${index}_choice`;
    const existsKey = `target_${index}_exists`;
    choiceKeys[target.id] = choiceKey;
    existsKeys[target.id] = existsKey;

    questions[choiceKey] = {
      type: "choice",
      instructions: {
        question: `Which candidate is the most specific text region that contains the full ${target.name}?`,
        target: target.description,
        guidance:
          "Prefer a region that includes the whole target and as little unrelated navigation, footer, sidebar, or other content as possible.",
      },
      criteria: choiceCriteria,
    };

    questions[existsKey] = {
      type: "noul",
      instructions: {
        question: `Does any candidate contain the full ${target.name}?`,
        target: target.description,
      },
      criteria: {
        true: "At least one candidate visibly contains the described target content.",
        false:
          "No candidate contains the described target; the page only has unrelated content, navigation, or incomplete fragments.",
      },
    };
  });

  const candidateState = Object.fromEntries(
    candidates.map((candidate) => [
      candidate.id,
      {
        tag: candidate.tag,
        heading: candidate.heading,
        text_chars: candidate.textChars,
        paragraphs: candidate.paragraphs,
        link_density: Number(candidate.linkDensity.toFixed(2)),
        snippet: candidate.snippet,
        snippet_end: candidate.snippetEnd,
      },
    ]),
  );

  return {
    state: {
      page: { title: page.title, url: page.url },
      candidates: candidateState,
    },
    questions,
    choiceKeys,
    existsKeys,
    targetByIndex: targets,
  };
}
