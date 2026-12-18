import { describe, expect, it } from "vitest";
import {
  buildCheckQuestionPlan,
  buildFilterQuestionPlan,
  buildPageErrorQuestionPlan,
  buildSelectorQuestionPlan,
  groupChecksByPageContext,
} from "./questions";
import type { CandidateSummary, Check, Filter, TargetSpec } from "./types";

const columns = ["Title", "Location", "URL"];
const row = ["Aurora Headphones", "Audio", "https://example.com/pages/1"];

function filter(overrides: Partial<Filter>): Filter {
  return {
    id: "f1",
    ref: "f1",
    label: "Filter",
    columnIndex: 0,
    question: "Is this an audio product?",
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
        filter({ id: "title", columnIndex: 0, question: "Is this an audio product?" }),
        filter({ id: "location", columnIndex: 1, question: "Is this in the audio category?" }),
      ],
      columns,
      row,
    );

    expect(plan.state).toEqual({
      row: {
        Title: "Aurora Headphones",
        Location: "Audio",
      },
    });
    expect(Object.keys(plan.questions)).toEqual(["filter_0", "filter_1"]);
    expect(plan.questions.filter_0).toMatchObject({
      type: "noul",
      instructions: { question: "Is this an audio product?", field: "Title" },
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
      row: {
        Title: "Aurora Headphones",
        Location: "Audio",
        URL: "https://example.com/pages/1",
      },
    });
  });

  it("includes context only for the question that specifies it", () => {
    const plan = buildFilterQuestionPlan(
      [
        filter({
          id: "with_context",
          columnIndex: 0,
          context: "Compare this title with the approved product list.",
        }),
        filter({ id: "without_context", columnIndex: 1 }),
      ],
      columns,
      row,
    );

    expect(plan.questions.filter_0).toMatchObject({
      instructions: {
        question: "Is this an audio product?",
        field: "Title",
        context: "Compare this title with the approved product list.",
      },
    });
    expect(plan.questions.filter_1).toMatchObject({
      instructions: { question: "Is this an audio product?", field: "Location" },
    });
  });

  it("adds criteria only when both sides are supplied", () => {
    const without = buildFilterQuestionPlan([filter({})], columns, row);
    expect((without.questions.filter_0 as { criteria?: unknown }).criteria).toBeUndefined();

    const withCriteria = buildFilterQuestionPlan(
      [
        filter({
          trueCriteria: "Explicitly available",
          falseCriteria: "Currently unavailable",
        }),
      ],
      columns,
      row,
    );
    expect((withCriteria.questions.filter_0 as { criteria?: unknown }).criteria).toEqual({
      true: "Explicitly available",
      false: "Currently unavailable",
    });
  });
});

describe("buildCheckQuestionPlan", () => {
  it("puts the target and text into state", () => {
    const check: Check = {
      id: "c1",
      ref: "c1",
      label: "Stock",
      targetId: "t1",
      question: "Is this item in stock?",
      trueCriteria: "Availability is explicit",
      falseCriteria: "Unavailable is explicit",
      yesThreshold: 0.7,
      noThreshold: 0.3,
    };
    const plan = buildCheckQuestionPlan(
      [check],
      { name: "Product overview", description: "The main description" },
      { title: "Aurora Headphones", url: "https://example.com/pages/1" },
      "This item is in stock.",
    );
    expect(plan.state).toEqual({
      page: { title: "Aurora Headphones", url: "https://example.com/pages/1" },
      target: { name: "Product overview", description: "The main description" },
      text: "This item is in stock.",
    });
    expect(plan.questions.check_0).toMatchObject({
      type: "noul",
      instructions: "Is this item in stock?",
      criteria: { true: "Availability is explicit", false: "Unavailable is explicit" },
    });
    expect(plan.keyToCheck.check_0.id).toBe("c1");
  });

  it("includes page-check context in that check's instructions", () => {
    const check: Check = {
      id: "c1",
      ref: "c1",
      label: "Tone",
      targetId: "page",
      question: "Does the page match the preferred tone?",
      context: "Prefer concise, factual language.",
      trueCriteria: "",
      falseCriteria: "",
      yesThreshold: 0.7,
      noThreshold: 0.3,
    };
    const plan = buildCheckQuestionPlan(
      [check],
      { name: "Full page", description: "All visible text." },
      { title: "Example", url: "https://example.com" },
      "This page is concise and factual.",
    );
    expect(plan.questions.check_0).toMatchObject({
      instructions: {
        question: "Does the page match the preferred tone?",
        context: "Prefer concise, factual language.",
      },
    });
  });
});

describe("buildPageErrorQuestionPlan", () => {
  it("asks whether the page claims an error using the page text", () => {
    const plan = buildPageErrorQuestionPlan(
      { title: "Something went wrong", url: "https://example.com/pages/1" },
      "An error occurred while loading this page.",
    );

    expect(plan.state).toEqual({
      page: { title: "Something went wrong", url: "https://example.com/pages/1" },
      text: "An error occurred while loading this page.",
    });
    expect(plan.questions[plan.key]).toMatchObject({
      type: "noul",
      instructions: "Does the page claim there was an error?",
      criteria: {
        true: expect.stringContaining("error occurred"),
        false: expect.stringContaining("ordinary content"),
      },
    });
  });
});

function check(overrides: Partial<Check>): Check {
  return {
    id: "c1",
    ref: "c1",
    label: "Check",
    targetId: "t1",
    question: "Is this true?",
    trueCriteria: "",
    falseCriteria: "",
    yesThreshold: 0.7,
    noThreshold: 0.3,
    ...overrides,
  };
}

describe("groupChecksByPageContext", () => {
  const contexts = [
    {
      id: "ctx_policy",
      name: "Policy",
      text: "Only current offers.",
      createdAt: 1,
      updatedAt: 1,
    },
  ];

  it("bundles identical page text and context while separating other combinations", () => {
    const groups = groupChecksByPageContext(
      [
        check({ id: "a", targetId: "t1", contextMode: "saved", contextIds: ["ctx_policy"] }),
        check({ id: "b", targetId: "t1", contextMode: "saved", contextIds: ["ctx_policy"] }),
        check({ id: "c", targetId: "t1", contextMode: "custom", context: "Different" }),
        check({ id: "d", targetId: "t2", contextMode: "saved", contextIds: ["ctx_policy"] }),
      ],
      { t1: "Target one text", t2: "Target two text" },
      contexts,
    );

    expect(groups).toHaveLength(3);
    expect(
      groups.find((group) => group.targetKey === "t1" && group.context === "Only current offers.")
        ?.checks.map((item) => item.id),
    ).toEqual(["a", "b"]);
    expect(
      groups.find((group) => group.context === "Different")?.checks.map((item) => item.id),
    ).toEqual(["c"]);
    expect(
      groups.find((group) => group.targetKey === "t2")?.checks.map((item) => item.id),
    ).toEqual(["d"]);
  });

  it("falls back to the page text when a target has no extraction", () => {
    const groups = groupChecksByPageContext(
      [check({ id: "a", targetId: "missing" })],
      { page: "All visible text" },
      contexts,
    );
    expect(groups).toEqual([
      { targetKey: "page", context: "", checks: [expect.objectContaining({ id: "a" })] },
    ]);
  });
});

describe("buildSelectorQuestionPlan", () => {
  it("creates a choice and companion existence question per target", () => {
    const targets: TargetSpec[] = [
      { id: "t1", name: "Product overview", description: "The main product description." },
      { id: "t2", name: "Price", description: "The listed price." },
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
      title: "Aurora Headphones",
      url: "https://example.com/pages/1",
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
      page: { title: "Aurora Headphones", url: "https://example.com/pages/1" },
      candidates: {
        c01: { heading: "About the role", text_chars: 1200, snippet_end: "Ship things." },
        c02: { heading: "Salary", text_chars: 30, snippet_end: "" },
      },
    });
  });
});
