import type {
  CandidateSummary,
  Check,
  Filter,
  TargetSpec,
} from "./types";
import type { JevQuestions, NoulQuestion } from "./jev";

export interface FilterQuestionPlan {
  state: unknown;
  questions: JevQuestions;
  keyToFilter: Record<string, Filter>;
}

export function buildFilterQuestionPlan(
  filters: Filter[],
  columns: string[],
  row: string[],
): FilterQuestionPlan {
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
    const instructions =
      filter.columnIndex >= 0 && field
        ? { question: filter.question, field }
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
    state: { listing: filterState },
    questions,
    keyToFilter,
  };
}

export interface CheckQuestionPlan {
  state: unknown;
  questions: JevQuestions;
  keyToCheck: Record<string, Check>;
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
    const question: NoulQuestion = {
      type: "noul",
      instructions: check.question,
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
