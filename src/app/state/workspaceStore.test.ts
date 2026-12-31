import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../shared/constants";
import { parseTsv } from "../../shared/dataset";
import type { PresetConfig } from "../../shared/types";
import { emptyWorkspace, useWorkspaceStore } from "./workspaceStore";

function makeConfig(): PresetConfig {
  return {
    urlColumnIndex: 2,
    urlColumnName: "URL",
    dedupeUrls: true,
    filters: [
      {
        id: "filter_import_1",
        ref: "f1",
        label: "Category",
        columnIndex: 2,
        columnName: "Category",
        question: "Is this an audio product?",
        trueCriteria: "",
        falseCriteria: "",
        yesThreshold: 0.7,
        noThreshold: 0.3,
      },
      {
        id: "filter_import_2",
        ref: "f2",
        label: "Missing column",
        columnIndex: 4,
        columnName: "Discontinued",
        question: "Is this discontinued?",
        trueCriteria: "",
        falseCriteria: "",
        yesThreshold: 0.7,
        noThreshold: 0.3,
      },
    ],
    targets: [],
    checks: [],
    settings: {
      delayMs: DEFAULT_SETTINGS.delayMs,
      settleMs: DEFAULT_SETTINGS.settleMs,
      maxTextChars: DEFAULT_SETTINGS.maxTextChars,
      onUncertain: "skip",
      pauseOnMatch: true,
      selectorMode: "manual",
    },
    prefilterExpressions: [],
    pageExpressions: [],
    reuseCachedLinks: false,
  };
}

describe("workspace condition editing", () => {
  beforeEach(() => {
    useWorkspaceStore.setState({ ...emptyWorkspace(), hydrated: true });
  });

  it("starts with no expressions and adds named blank expressions", () => {
    const store = useWorkspaceStore.getState();
    expect(store.prefilterExpressions).toEqual([]);
    expect(store.pageExpressions).toEqual([]);

    store.addPrefilterExpression();
    const expression = useWorkspaceStore.getState().prefilterExpressions[0];
    expect(expression).toMatchObject({
      name: "Expression 1",
      expression: "",
    });
  });

  it("clears pre-screen and page results when pre-screen settings change", () => {
    const filter = makeConfig().filters[0]!;
    useWorkspaceStore.setState({
      ...emptyWorkspace(),
      hydrated: true,
      dataset: { columns: ["Name", "Category", "URL"], rows: [["A", "Audio", "https://example.com"]] },
      urlColumnIndex: 2,
      filters: [filter],
      rows: [
        {
          prefilter: { status: "passed", checks: {} },
          page: { status: "matched", checks: {}, extractions: {} },
        },
      ],
      prefilter: { status: "done", completed: 1, total: 1 },
      run: { status: "finished", queue: [0], index: 1 },
    });

    useWorkspaceStore.getState().updateFilter(filter.id, { question: "Changed question?" });
    const state = useWorkspaceStore.getState();
    expect(state.rows).toEqual([{}]);
    expect(state.prefilter).toMatchObject({ status: "idle", completed: 0, total: 0 });
    expect(state.run).toMatchObject({ status: "idle", queue: [], index: 0 });
  });

  it("reorders and duplicates filters without reusing references", () => {
    const store = useWorkspaceStore.getState();
    store.addFilter();
    store.addFilter();
    const [first, second] = useWorkspaceStore.getState().filters;
    expect(first?.ref).toBe("f1");
    expect(second?.ref).toBe("f2");

    useWorkspaceStore.getState().duplicateFilter(first!.id);
    let filters = useWorkspaceStore.getState().filters;
    expect(filters).toHaveLength(3);
    expect(filters[1]).toMatchObject({ label: "Filter 1 copy", ref: "f3" });
    expect(filters[1]!.id).not.toBe(first!.id);

    useWorkspaceStore.getState().moveFilter(second!.id, -1);
    filters = useWorkspaceStore.getState().filters;
    expect(filters.map((filter) => filter.ref)).toEqual(["f1", "f2", "f3"]);
  });

  it("re-binds imported column names on the current dataset", () => {
    useWorkspaceStore.setState({
      ...emptyWorkspace(),
      hydrated: true,
      dataset: { columns: ["Name", "Category", "Link"], rows: [] },
      urlColumnIndex: 2,
    });

    useWorkspaceStore.getState().applyConfig(makeConfig());
    const state = useWorkspaceStore.getState();
    expect(state.urlColumnIndex).toBeNull();
    expect(state.filters[0]).toMatchObject({
      columnIndex: 1,
      columnName: "Category",
    });
    expect(state.filters[1]).toMatchObject({
      columnIndex: -1,
      columnName: "Discontinued",
    });
  });

  it("keeps matching column bindings when the dataset changes", () => {
    useWorkspaceStore.setState({
      ...emptyWorkspace(),
      hydrated: true,
      dataset: {
        columns: ["Name", "Category", "URL"],
        rows: [["Aurora", "Audio", "https://example.com/old"]],
      },
      urlColumnIndex: 2,
      filters: [
        {
          id: "filter_1",
          ref: "f1",
          label: "Category",
          columnIndex: 1,
          columnName: "Category",
          question: "Is this an audio product?",
          trueCriteria: "",
          falseCriteria: "",
          yesThreshold: 0.7,
          noThreshold: 0.3,
        },
      ],
    });

    useWorkspaceStore.getState().applyDataset("new", {
      columns: ["Category", "URL", "Price"],
      rows: [["Audio", "https://example.com/new", "99"]],
    });
    const state = useWorkspaceStore.getState();
    expect(state.urlColumnIndex).toBe(1);
    expect(state.filters[0]).toMatchObject({
      columnIndex: 0,
      columnName: "Category",
    });
  });

  it("reorders and duplicates named expressions", () => {
    const store = useWorkspaceStore.getState();
    store.addPageExpression();
    store.addPageExpression();
    const [first, second] = useWorkspaceStore.getState().pageExpressions;
    useWorkspaceStore.getState().updatePageExpression(first!.id, { name: "Main gate" });
    useWorkspaceStore.getState().duplicatePageExpression(first!.id);

    let expressions = useWorkspaceStore.getState().pageExpressions;
    expect(expressions.map((expression) => expression.name)).toEqual([
      "Main gate",
      "Main gate copy",
      "Expression 2",
    ]);
    expect(expressions[1]!.expression).toBe("");
    expect(expressions[1]!.id).not.toBe(first!.id);

    useWorkspaceStore.getState().movePageExpression(second!.id, -1);
    expressions = useWorkspaceStore.getState().pageExpressions;
    expect(expressions.map((expression) => expression.name)).toEqual([
      "Main gate",
      "Expression 2",
      "Main gate copy",
    ]);
  });

  it("adds reusable contexts and clears references when one is removed", () => {
    const store = useWorkspaceStore.getState();
    store.addContext({ name: "Policy", text: "Only current offers." });
    store.addContext({ name: "Policy", text: "A second policy." });
    const [first, second] = useWorkspaceStore.getState().contexts;
    expect(first?.name).toBe("Policy");
    expect(second?.name).toBe("Policy 2");

    const filter = makeConfig().filters[0]!;
    useWorkspaceStore.setState({
      filters: [
        {
          ...filter,
          contextMode: "saved",
          contextIds: [first!.id, second!.id],
        },
      ],
    });
    useWorkspaceStore.getState().removeContext(second!.id);
    expect(useWorkspaceStore.getState().filters[0]).toMatchObject({
      contextMode: "saved",
      contextIds: [first!.id],
    });

    useWorkspaceStore.getState().removeContext(first!.id);
    expect(useWorkspaceStore.getState().filters[0]).toMatchObject({
      contextMode: "none",
      contextIds: [],
    });
  });

  it("applies a configuration context library and binds selected ids", () => {
    const config = makeConfig();
    config.contexts = [
      {
        id: "ctx_1",
        name: "Policy",
        text: "Only current offers.",
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    config.checks = [
      {
        id: "check_1",
        ref: "c1",
        label: "Relevant",
        targetId: "page",
        question: "Is this relevant?",
        contextMode: "saved",
        contextIds: ["ctx_1"],
        trueCriteria: "",
        falseCriteria: "",
        yesThreshold: 0.7,
        noThreshold: 0.3,
      },
    ];

    useWorkspaceStore.setState({ ...emptyWorkspace(), hydrated: true });
    useWorkspaceStore.getState().applyConfig(config);
    const state = useWorkspaceStore.getState();
    expect(state.contexts).toEqual(config.contexts);
    expect(state.checks[0]).toMatchObject({
      contextMode: "saved",
      contextIds: ["ctx_1"],
    });
  });

  it("removes duplicate dataset rows when a URL column is chosen and restores them when deduplication is off", () => {
    const sourceText =
      "Name\tURL\nFirst\thttps://example.com/item#top\nSecond\thttps://EXAMPLE.com/item\nThird\thttps://example.com/other\n";
    useWorkspaceStore.setState({
      ...emptyWorkspace(),
      hydrated: true,
      sourceText,
      dataset: parseTsv(sourceText),
      urlColumnIndex: null,
      dedupeUrls: true,
      rows: [{}, {}, {}],
    });

    useWorkspaceStore.getState().setUrlColumnIndex(1);
    let state = useWorkspaceStore.getState();
    expect(state.dataset?.rows.map((row) => row[0])).toEqual(["First", "Third"]);
    expect(state.rows).toHaveLength(2);

    useWorkspaceStore.getState().setDedupeUrls(false);
    state = useWorkspaceStore.getState();
    expect(state.dataset?.rows.map((row) => row[0])).toEqual(["First", "Second", "Third"]);
    expect(state.rows).toHaveLength(3);
  });

  it("clears the whole current state while keeping settings and the API connection", () => {
    useWorkspaceStore.setState({
      ...emptyWorkspace(),
      hydrated: true,
      sourceText: "Name\tURL\nA\thttps://example.com",
      dataset: { columns: ["Name", "URL"], rows: [["A", "https://example.com"]] },
      urlColumnIndex: 1,
      filters: [makeConfig().filters[0]!],
      contexts: [
        { id: "ctx", name: "Policy", text: "Text", createdAt: 1, updatedAt: 1 },
      ],
      settings: {
        ...DEFAULT_SETTINGS,
        model: "custom-model",
        baseUrl: "https://custom.example",
      },
    });

    useWorkspaceStore.getState().clearWorkspace();
    const state = useWorkspaceStore.getState();
    expect(state.dataset).toBeNull();
    expect(state.filters).toEqual([]);
    expect(state.contexts).toEqual([]);
    expect(state.rows).toEqual([]);
    expect(state.settings.model).toBe("custom-model");
    expect(state.settings.baseUrl).toBe("https://custom.example");
  });
});

describe("screening row selection", () => {
  beforeEach(() => {
    useWorkspaceStore.setState({ ...emptyWorkspace(), hydrated: true });
  });

  it("stores and persists a row selection", async () => {
    useWorkspaceStore.getState().setRowSelection({ rows: "2-4", includeExcluded: true });
    expect(useWorkspaceStore.getState().rowSelection).toEqual({
      rows: "2-4",
      includeExcluded: true,
    });

    const { toPersistedWorkspace } = await import("../storage/workspace");
    const persisted = toPersistedWorkspace(useWorkspaceStore.getState());
    expect(persisted.rowSelection).toEqual({ rows: "2-4", includeExcluded: true });
  });

  it("clears the row selection when the dataset or pre-screen changes", () => {
    useWorkspaceStore.getState().setRowSelection({ rows: "1", includeExcluded: false });
    useWorkspaceStore.getState().applyDataset("URL\nhttps://example.com", {
      columns: ["URL"],
      rows: [["https://example.com"]],
    });
    expect(useWorkspaceStore.getState().rowSelection).toBeUndefined();

    useWorkspaceStore.getState().setRowSelection({ rows: "1", includeExcluded: false });
    useWorkspaceStore.getState().startPrefilter(1, "sig");
    expect(useWorkspaceStore.getState().rowSelection).toBeUndefined();
  });

  it("keeps results outside the queue for a custom subset run", () => {
    useWorkspaceStore.setState({
      ...emptyWorkspace(),
      hydrated: true,
      dataset: {
        columns: ["URL"],
        rows: [["https://example.com/1"], ["https://example.com/2"]],
      },
      urlColumnIndex: 0,
      rows: [
        { page: { status: "matched", checks: {}, extractions: {} } },
        { page: { status: "matched", checks: {}, extractions: {} } },
      ],
    });
    useWorkspaceStore.getState().preparePageRun([1], "sig", { preserveOutsideQueue: true });
    const state = useWorkspaceStore.getState();
    expect(state.rows[0]?.page?.status).toBe("matched");
    expect(state.rows[1]?.page?.status).toBe("queued");
    expect(state.run.queue).toEqual([1]);
  });
});
