import { describe, expect, it } from "vitest";
import {
  buildCheckQuestionPlan,
  buildFilterQuestionPlan,
  buildSelectorQuestionPlan,
} from "./questions";
import type { CandidateSummary, Check, Filter, TargetSpec } from "./types";

const columns = ["Title", "Location", "URL"];
const row = ["Platform Engineer", "Remote (US)", "https://example.com/jobs/1"];

function filter(overrides: Partial<Filter>): Filter {
  return {
    id: "f1",
    label: "Filter",
    columnIndex: 0,
    question: "Is this an engineering role?",
    trueCriteria: "",
    falseCriteria: "",
    yesThreshold: 0.7,
    noThreshold: 0.3,
    ...overrides,
  };
}

describe("buildFilterQuestionPlan", () => {
  it("only includes referenced columns for column filters", () => {
    const plan = buildFilterQuestionPlan(
      [
        filter({ id: "title", columnIndex: 0, question: "Is this an engineering role?" }),
        filter({ id: "location", columnIndex: 1, question: "Does this location allow remote work?" }),
      ],
      columns,
      row,
    );

    expect(plan.state).toEqual({
      listing: {
        Title: "Platform Engineer",
        Location: "Remote (US)",
      },
    });
    expect(Object.keys(plan.questions)).toEqual(["filter_0", "filter_1"]);
    expect(plan.questions.filter_0).toMatchObject({
      type: "noul",
      instructions: { question: "Is this an engineering role?", field: "Title" },
    });
    expect(plan.keyToFilter.filter_1.id).toBe("location");
  });

  it("uses the whole row when a whole-row filter is present", () => {
    const plan = buildFilterQuestionPlan(
      [filter({ id: "row", columnIndex: -1, question: "Is this a good fit?" })],
      columns,
      row,
    );
    expect(plan.state).toEqual({
      listing: {
        Title: "Platform Engineer",
        Location: "Remote (US)",
        URL: "https://example.com/jobs/1",
      },
    });
  });

  it("adds criteria only when both sides are supplied", () => {
    const without = buildFilterQuestionPlan([filter({})], columns, row);
    expect((without.questions.filter_0 as { criteria?: unknown }).criteria).toBeUndefined();

    const withCriteria = buildFilterQuestionPlan(
      [
        filter({
          trueCriteria: "Explicitly remote",
          falseCriteria: "Requires an office",
        }),
      ],
      columns,
      row,
    );
    expect((withCriteria.questions.filter_0 as { criteria?: unknown }).criteria).toEqual({
      true: "Explicitly remote",
      false: "Requires an office",
    });
  });
});

describe("buildCheckQuestionPlan", () => {
  it("puts the target and text into state", () => {
    const check: Check = {
      id: "c1",
      label: "Remote",
      targetId: "t1",
      question: "Is this fully remote?",
      trueCriteria: "Remote is explicit",
      falseCriteria: "On-site is explicit",
      yesThreshold: 0.7,
      noThreshold: 0.3,
    };
    const plan = buildCheckQuestionPlan(
      [check],
      { name: "Job description", description: "The main description" },
      { title: "Platform Engineer", url: "https://example.com/jobs/1" },
      "This role is fully remote.",
    );
    expect(plan.state).toEqual({
      page: { title: "Platform Engineer", url: "https://example.com/jobs/1" },
      target: { name: "Job description", description: "The main description" },
      text: "This role is fully remote.",
    });
    expect(plan.questions.check_0).toMatchObject({
      type: "noul",
      instructions: "Is this fully remote?",
      criteria: { true: "Remote is explicit", false: "On-site is explicit" },
    });
    expect(plan.keyToCheck.check_0.id).toBe("c1");
  });
});

describe("buildSelectorQuestionPlan", () => {
  it("creates a choice and companion existence question per target", () => {
    const targets: TargetSpec[] = [
      { id: "t1", name: "Job description", description: "The main role description." },
      { id: "t2", name: "Salary", description: "The compensation range." },
    ];
    const candidates: CandidateSummary[] = [
      {
        id: "c01",
        tag: "section",
        selector: "main > section:nth-of-type(1)",
        heading: "About the role",
        snippet: "Build things.",
        snippetEnd: "Ship things.",
        textChars: 1200,
        paragraphs: 5,
        linkDensity: 0.02,
      },
      {
        id: "c02",
        tag: "p",
        selector: "main > p:nth-of-type(3)",
        heading: "Salary",
        snippet: "The range is $100k–$140k.",
        snippetEnd: "",
        textChars: 30,
        paragraphs: 0,
        linkDensity: 0,
      },
    ];

    const plan = buildSelectorQuestionPlan(targets, candidates, {
      title: "Platform Engineer",
      url: "https://example.com/jobs/1",
    });

    expect(plan.choiceKeys).toEqual({
      t1: "target_0_choice",
      t2: "target_1_choice",
    });
    expect(plan.existsKeys).toEqual({
      t1: "target_0_exists",
      t2: "target_1_exists",
    });
    expect(plan.questions.target_0_choice).toMatchObject({
      type: "choice",
      criteria: { c01: null, c02: null },
    });
    expect(plan.questions.target_0_exists).toMatchObject({ type: "noul" });
    expect(plan.state).toMatchObject({
      page: { title: "Platform Engineer", url: "https://example.com/jobs/1" },
      candidates: {
        c01: { heading: "About the role", text_chars: 1200, snippet_end: "Ship things." },
        c02: { heading: "Salary", text_chars: 30, snippet_end: "" },
      },
    });
  });
});
