import { useMemo, useState } from "react";
import { uniqueColumnValues } from "../../shared/dataset";
import {
  FILTER_KIND_LABELS,
  filterKind,
  normalizeCategoryMode,
  normalizeCategoryValues,
  normalizeNumberOperator,
  normalizeTextOperator,
  ruleNeedsColumn,
} from "../../shared/filterRule";
import type {
  Check,
  ContextEntry,
  Filter,
  FilterKind,
  NumberOperator,
  TargetSpec,
  TextOperator,
} from "../../shared/types";
import { contextModeOf, selectedContextIds } from "../../shared/context";
import { ActivityIcon, ChevronDownIcon, ChevronUpIcon, CopyIcon, FilterIcon, RefreshIcon, TrashIcon } from "./icons";
import { Button, Details, Field, ThresholdControl } from "./ui";

const FILTER_KIND_OPTIONS: FilterKind[] = ["jev", "number", "text", "category"];

const NUMBER_OPTIONS: Array<[NumberOperator, string]> = [
  ["lt", "is less than"],
  ["lte", "is less than or equal to"],
  ["eq", "equals"],
  ["neq", "does not equal"],
  ["gt", "is greater than"],
  ["gte", "is greater than or equal to"],
  ["between", "is between"],
  ["not_between", "is not between"],
];

const TEXT_OPTIONS: Array<[TextOperator, string]> = [
  ["equals", "is exactly"],
  ["not_equals", "is not exactly"],
  ["contains", "contains"],
  ["not_contains", "does not contain"],
  ["starts_with", "starts with"],
  ["ends_with", "ends with"],
];

export function ConditionCard<T extends Filter | Check>({
  kind,
  item,
  index,
  total,
  columns = [],
  targets = [],
  contexts = [],
  rows = [],
  disabled = false,
  onChange,
  onRemove,
  onDuplicate,
  onMove,
  onOpenSettings,
}: {
  kind: "filter" | "check";
  item: T;
  index: number;
  total: number;
  columns?: string[];
  targets?: TargetSpec[];
  contexts?: ContextEntry[];
  rows?: string[][];
  disabled?: boolean;
  onChange: (patch: Partial<T>) => void;
  onRemove: () => void;
  onDuplicate: () => void;
  onMove: (direction: -1 | 1) => void;
  onOpenSettings?: () => void;
}) {
  const [categorySearch, setCategorySearch] = useState("");
  const isFilter = kind === "filter";
  const label = isFilter ? "filter" : "check";
  const Icon = isFilter ? FilterIcon : ActivityIcon;
  const filterItem = isFilter ? (item as Filter) : null;
  const filterType = filterItem ? filterKind(filterItem) : "jev";
  const isRule = isFilter && filterType !== "jev";
  const questionHint = isFilter
    ? "Ask one observable question. The selected row data is supplied as state."
    : "Ask one observable question about the extracted text.";
  const criteriaPlaceholder = isFilter
    ? {
        yes: "The row explicitly mentions the thing you are looking for.",
        no: "The row clearly does not match the condition.",
      }
    : {
        yes: "The page explicitly says the item is available.",
        no: "The page says the item is unavailable or discontinued.",
      };
  const savedColumnName = filterItem?.columnName?.trim() ?? "";
  const unresolvedColumn =
    Boolean(filterItem) &&
    savedColumnName.length > 0 &&
    columns[filterItem!.columnIndex] !== savedColumnName;
  const contextMode = contextModeOf(item);
  const selectedIds = selectedContextIds(item);
  const selectedCategories = normalizeCategoryValues(filterItem?.categoryValues);
  const categoryOptions = useMemo(() => {
    if (!filterItem || filterType !== "category") return [];
    return uniqueColumnValues(rows, filterItem.columnIndex);
  }, [filterItem, filterType, rows]);
  const categoryValues = useMemo(() => {
    const missing = selectedCategories.filter((value) => !categoryOptions.includes(value));
    return [...categoryOptions, ...missing];
  }, [categoryOptions, selectedCategories]);
  const query = categorySearch.trim().toLocaleLowerCase();
  const visibleCategories = query
    ? categoryValues.filter((value) => value.toLocaleLowerCase().includes(query))
    : categoryValues;

  const updateFilter = (patch: Partial<Filter>) => {
    onChange(patch as Partial<T>);
  };

  const changeFilterType = (nextType: FilterKind) => {
    const patch: Partial<Filter> = {
      kind: nextType,
      numberOperator: normalizeNumberOperator(filterItem?.numberOperator),
      numberValue: filterItem?.numberValue ?? "",
      numberValue2: filterItem?.numberValue2 ?? "",
      textOperator: normalizeTextOperator(filterItem?.textOperator),
      textValue: filterItem?.textValue ?? "",
      textCaseSensitive: filterItem?.textCaseSensitive === true,
      categoryMode: normalizeCategoryMode(filterItem?.categoryMode),
      categoryValues: normalizeCategoryValues(filterItem?.categoryValues),
    };
    if (
      filterItem &&
      ruleNeedsColumn({ kind: nextType }) &&
      filterItem.columnIndex < 0 &&
      columns.length > 0
    ) {
      patch.columnIndex = 0;
      patch.columnName = columns[0] ?? null;
      patch.categoryValues = [];
    }
    updateFilter(patch);
  };

  const changeColumn = (columnIndex: number) => {
    const patch: Partial<Filter> = {
      columnIndex,
      columnName: columnIndex >= 0 ? (columns[columnIndex] ?? null) : null,
    };
    if (filterType === "category") patch.categoryValues = [];
    updateFilter(patch);
  };

  const toggleCategory = (value: string) => {
    const next = selectedCategories.includes(value)
      ? selectedCategories.filter((item) => item !== value)
      : [...selectedCategories, value];
    updateFilter({ categoryValues: next });
  };

  return (
    <div className="rule-card condition-card" data-condition-kind={kind}>
      <div className="rule-header">
        <div className="rule-title">
          <Icon size={18} />
          <input
            className="input input--title"
            value={item.label}
            onChange={(event) => onChange({ label: event.target.value } as Partial<T>)}
            placeholder={isFilter ? "Filter label" : "Check label"}
            disabled={disabled}
            aria-label={isFilter ? "Filter label" : "Check label"}
          />
          <code>{item.ref}</code>
        </div>
        <div className="rule-actions">
          <Button
            size="sm"
            variant={item.inverted ? "primary" : "ghost"}
            onClick={() => onChange({ inverted: !item.inverted } as Partial<T>)}
            disabled={disabled}
            aria-pressed={Boolean(item.inverted)}
            title={`Invert this ${label}'s yes/no result`}
          >
            <RefreshIcon size={14} /> Flip yes/no
          </Button>
          <button
            className="icon-button"
            type="button"
            onClick={() => onMove(-1)}
            disabled={disabled || index === 0}
            aria-label={`Move ${item.label || label} up`}
            title="Move up"
          >
            <ChevronUpIcon size={17} />
          </button>
          <button
            className="icon-button"
            type="button"
            onClick={() => onMove(1)}
            disabled={disabled || index === total - 1}
            aria-label={`Move ${item.label || label} down`}
            title="Move down"
          >
            <ChevronDownIcon size={17} />
          </button>
          <button
            className="icon-button"
            type="button"
            onClick={onDuplicate}
            disabled={disabled}
            aria-label={`Duplicate ${item.label || label}`}
            title={`Duplicate ${label}`}
          >
            <CopyIcon size={16} />
          </button>
          <button
            className="icon-button"
            type="button"
            onClick={onRemove}
            disabled={disabled}
            aria-label={`Remove ${item.label || label}`}
            title={`Remove ${label}`}
          >
            <TrashIcon size={17} />
          </button>
        </div>
      </div>

      <div className="form-grid form-grid--2">
        {isFilter ? (
          <Field
            label="Column"
            error={
              unresolvedColumn
                ? `Saved column “${savedColumnName}” is not in this dataset. Choose a column again.`
                : undefined
            }
          >
            <select
              className="select"
              value={filterItem!.columnIndex}
              onChange={(event) => changeColumn(Number(event.target.value))}
              disabled={disabled}
            >
              <option value={-1}>Whole row</option>
              {columns.map((column, columnIndex) => (
                <option key={`${column}_${columnIndex}`} value={columnIndex}>
                  {column}
                </option>
              ))}
            </select>
            {unresolvedColumn ? (
              <button
                className="link-button"
                type="button"
                onClick={() => updateFilter({ columnIndex: -1, columnName: null })}
                disabled={disabled}
              >
                Use the whole row instead
              </button>
            ) : null}
          </Field>
        ) : (
          <Field label="Judge">
            <select
              className="select"
              value={(item as Check).targetId}
              onChange={(event) =>
                onChange({ targetId: event.target.value } as unknown as Partial<T>)
              }
              disabled={disabled}
            >
              <option value="page">Full page text</option>
              {targets.map((target) => (
                <option key={target.id} value={target.id}>
                  {target.name || "Untitled target"}
                </option>
              ))}
            </select>
          </Field>
        )}

        {isFilter ? (
          <Field
            label="Filter type"
            hint={
              isRule
                ? "Local rule. It runs without TypeSafe and still provides a pass score to expressions."
                : "Ask TypeSafe Jev for a calibrated probability."
            }
          >
            <select
              className="select"
              value={filterType}
              onChange={(event) => changeFilterType(event.target.value as FilterKind)}
              disabled={disabled}
            >
              {FILTER_KIND_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {FILTER_KIND_LABELS[option]}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <Field label="Yes/no question" hint={questionHint}>
            <textarea
              className="textarea textarea--small"
              rows={2}
              value={item.question}
              onChange={(event) => onChange({ question: event.target.value } as Partial<T>)}
              placeholder="Is this item currently in stock?"
              disabled={disabled}
            />
          </Field>
        )}
      </div>

      {isFilter && !isRule ? (
        <Field label="Yes/no question" hint={questionHint}>
          <textarea
            className="textarea textarea--small"
            rows={2}
            value={item.question}
            onChange={(event) => onChange({ question: event.target.value } as Partial<T>)}
            placeholder="Does this row look like a product page?"
            disabled={disabled}
          />
        </Field>
      ) : null}

      {isFilter && filterType === "number" ? (
        <div className="rule-editor">
          <div className="form-grid form-grid--2">
            <Field label="Number comparison">
              <select
                className="select"
                value={normalizeNumberOperator(filterItem?.numberOperator)}
                onChange={(event) =>
                  updateFilter({
                    numberOperator: normalizeNumberOperator(event.target.value),
                  })
                }
                disabled={disabled}
              >
                {NUMBER_OPTIONS.map(([value, text]) => (
                  <option key={value} value={value}>
                    {text}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label={
                filterItem?.numberOperator === "between" ||
                filterItem?.numberOperator === "not_between"
                  ? "Range start"
                  : "Comparison value"
              }
              hint="The first number in the cell is used, so $1,299 and 1299 both work."
            >
              <input
                className="input"
                type="number"
                step="any"
                value={filterItem?.numberValue ?? ""}
                onChange={(event) => updateFilter({ numberValue: event.target.value })}
                placeholder="e.g. 100"
                disabled={disabled}
              />
            </Field>
          </div>
          {filterItem?.numberOperator === "between" ||
          filterItem?.numberOperator === "not_between" ? (
            <Field label="Range end">
              <input
                className="input"
                type="number"
                step="any"
                value={filterItem?.numberValue2 ?? ""}
                onChange={(event) => updateFilter({ numberValue2: event.target.value })}
                placeholder="e.g. 250"
                disabled={disabled}
              />
            </Field>
          ) : null}
        </div>
      ) : null}

      {isFilter && filterType === "text" ? (
        <div className="rule-editor">
          <div className="form-grid form-grid--2">
            <Field label="Text comparison">
              <select
                className="select"
                value={normalizeTextOperator(filterItem?.textOperator)}
                onChange={(event) =>
                  updateFilter({ textOperator: normalizeTextOperator(event.target.value) })
                }
                disabled={disabled}
              >
                {TEXT_OPTIONS.map(([value, text]) => (
                  <option key={value} value={value}>
                    {text}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Text to match"
              hint={
                filterItem?.columnIndex === -1
                  ? "Whole-row text is checked."
                  : "Only the selected column is checked."
              }
            >
              <input
                className="input"
                value={filterItem?.textValue ?? ""}
                onChange={(event) => updateFilter({ textValue: event.target.value })}
                placeholder="e.g. bluetooth"
                disabled={disabled}
              />
            </Field>
          </div>
          <label className="check-field check-field--inline">
            <input
              type="checkbox"
              checked={filterItem?.textCaseSensitive === true}
              onChange={(event) =>
                updateFilter({ textCaseSensitive: event.target.checked })
              }
              disabled={disabled}
            />
            <span>
              <strong>Case sensitive</strong>
              <small>Match the letter casing exactly.</small>
            </span>
          </label>
        </div>
      ) : null}

      {isFilter && filterType === "category" ? (
        <div className="rule-editor">
          <div className="form-grid form-grid--2">
            <Field
              label="Category mode"
              hint="Values are matched exactly against the selected column."
            >
              <select
                className="select"
                value={normalizeCategoryMode(filterItem?.categoryMode)}
                onChange={(event) =>
                  updateFilter({ categoryMode: normalizeCategoryMode(event.target.value) })
                }
                disabled={disabled}
              >
                <option value="include">Show only selected values</option>
                <option value="exclude">Hide selected values</option>
              </select>
            </Field>
            <Field
              label="Find a value"
              hint={`${categoryValues.length.toLocaleString()} unique value${
                categoryValues.length === 1 ? "" : "s"
              } in this column.`}
            >
              <input
                className="input"
                type="search"
                value={categorySearch}
                onChange={(event) => setCategorySearch(event.target.value)}
                placeholder="Filter the category list"
                disabled={disabled || filterItem?.columnIndex === -1}
              />
            </Field>
          </div>

          {filterItem?.columnIndex === -1 ? (
            <p className="field-hint">
              Choose a specific column to list its unique values as categories.
            </p>
          ) : (
            <>
              <div className="category-options" role="group" aria-label="Category values">
                {visibleCategories.length === 0 ? (
                  <p className="field-hint">No values match this search.</p>
                ) : (
                  visibleCategories.map((value) => {
                    const checked = selectedCategories.includes(value);
                    const missing = !categoryOptions.includes(value);
                    return (
                      <label className="category-option" key={value}>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={disabled}
                          onChange={() => toggleCategory(value)}
                        />
                        <span>
                          {value || "(blank)"}
                          {missing ? <small> not in current data</small> : null}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
              <div className="button-row">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    updateFilter({
                      categoryValues: [
                        ...new Set([...selectedCategories, ...visibleCategories]),
                      ],
                    })
                  }
                  disabled={disabled || visibleCategories.length === 0}
                >
                  Select all shown
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => updateFilter({ categoryValues: [] })}
                  disabled={disabled || selectedCategories.length === 0}
                >
                  Clear selected
                </Button>
              </div>
              <p className="field-hint">
                {selectedCategories.length.toLocaleString()} selected.{" "}
                {normalizeCategoryMode(filterItem?.categoryMode) === "include"
                  ? "Rows must match one of them."
                  : "Rows are hidden when they match one of them."}
              </p>
            </>
          )}
        </div>
      ) : null}

      {!isRule ? (
        <>
          <div className="context-editor">
            <Field
              label="Context"
              hint="No context, context typed for this question only, or one or more saved library entries."
            >
              <select
                className="select"
                value={contextMode}
                onChange={(event) => {
                  const mode = event.target.value;
                  if (mode === "custom") {
                    onChange({
                      contextMode: "custom",
                      context: item.context ?? "",
                    } as Partial<T>);
                  } else if (mode === "saved") {
                    onChange({ contextMode: "saved" } as Partial<T>);
                  } else {
                    onChange({ contextMode: "none" } as Partial<T>);
                  }
                }}
                disabled={disabled}
              >
                <option value="none">No context</option>
                <option value="custom">Type context for this question</option>
                <option value="saved">Use saved contexts</option>
              </select>
            </Field>

            {contextMode === "custom" ? (
              <Field
                label="Typed context"
                hint="Text only. Included only in this question alongside the row or page text."
              >
                <textarea
                  className="textarea textarea--small"
                  rows={3}
                  value={item.context ?? ""}
                  onChange={(event) =>
                    onChange({ contextMode: "custom", context: event.target.value } as Partial<T>)
                  }
                  placeholder="e.g. Compare this posting against the company’s homepage copy."
                  disabled={disabled}
                />
              </Field>
            ) : null}

            {contextMode === "saved" ? (
              <div className="field">
                <span className="field-label">Saved contexts</span>
                {contexts.length === 0 ? (
                  <p className="field-hint">
                    No saved contexts yet. Add one in Settings, then select it here.
                  </p>
                ) : (
                  <div className="context-options">
                    {contexts.map((entry) => {
                      const checked = selectedIds.includes(entry.id);
                      return (
                        <label className="context-option" key={entry.id}>
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={disabled}
                            onChange={() =>
                              onChange({
                                contextMode: "saved",
                                contextIds: checked
                                  ? selectedIds.filter((id) => id !== entry.id)
                                  : [...selectedIds, entry.id],
                              } as Partial<T>)
                            }
                          />
                          <span>
                            <strong>{entry.name}</strong>
                            <small>{contextPreview(entry.text)}</small>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
                <span className="field-hint">
                  Multiple contexts can be selected. They are combined in selection order.
                </span>
                {onOpenSettings ? (
                  <button
                    className="link-button"
                    type="button"
                    onClick={onOpenSettings}
                    disabled={disabled}
                  >
                    Manage context library in Settings
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          <ThresholdControl
            yesThreshold={item.yesThreshold}
            noThreshold={item.noThreshold}
            inverted={item.inverted}
            thresholdsEnabled={item.thresholdsEnabled !== false}
            onChange={(next) => onChange(next as Partial<T>)}
            onThresholdsEnabledChange={(enabled) =>
              onChange({ thresholdsEnabled: enabled } as Partial<T>)
            }
          />

          <Details summary="Optional criteria for the yes and no cases">
            <div className="form-grid form-grid--2">
              <Field label="Yes means">
                <textarea
                  className="textarea textarea--small"
                  rows={2}
                  value={item.trueCriteria}
                  onChange={(event) =>
                    onChange({ trueCriteria: event.target.value } as Partial<T>)
                  }
                  placeholder={criteriaPlaceholder.yes}
                  disabled={disabled}
                />
              </Field>
              <Field label="No means">
                <textarea
                  className="textarea textarea--small"
                  rows={2}
                  value={item.falseCriteria}
                  onChange={(event) =>
                    onChange({ falseCriteria: event.target.value } as Partial<T>)
                  }
                  placeholder={criteriaPlaceholder.no}
                  disabled={disabled}
                />
              </Field>
            </div>
            <p className="subtle">
              Fill both boxes or neither. Criteria help when the boundary is subtle; they are optional.
            </p>
          </Details>
        </>
      ) : null}
    </div>
  );
}

function contextPreview(text: string): string {
  const flattened = text.replace(/\s+/g, " ").trim();
  return flattened.length > 150 ? `${flattened.slice(0, 150)}…` : flattened;
}
