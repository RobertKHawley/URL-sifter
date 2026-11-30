import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import type { PresetConfig, ScreeningPreset } from "../../shared/types";
import { buildAiConfigurationPrompt } from "../model/aiConfigPrompt";
import {
  configFileName,
  configFromWorkspace,
  parseConfigFile,
  serializeConfigFile,
} from "../model/configFile";
import { useWorkspaceStore } from "../state/workspaceStore";
import { deletePreset, listPresets, savePreset } from "../storage/presets";
import {
  DatabaseIcon,
  DownloadIcon,
  PlusIcon,
  SparklesIcon,
  TrashIcon,
  UploadIcon,
} from "./icons";
import { Badge, Button, Callout, Field, Modal } from "./ui";

export function PresetsDialog({
  open,
  onClose,
  hasResults,
}: {
  open: boolean;
  onClose: () => void;
  hasResults: boolean;
}) {
  const state = useWorkspaceStore();
  const applyPreset = useWorkspaceStore((store) => store.applyPreset);
  const applyConfig = useWorkspaceStore((store) => store.applyConfig);
  const [presets, setPresets] = useState<ScreeningPreset[]>([]);
  const [name, setName] = useState("");
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [aiRequest, setAiRequest] = useState("");
  const [aiMessage, setAiMessage] = useState<{ tone: "success" | "error"; text: string } | null>(
    null,
  );
  const [pastedConfig, setPastedConfig] = useState("");
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [loading, setLoading] = useState(true);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setMessage(null);
    setAiMessage(null);
    setLoading(true);
    listPresets()
      .then(setPresets)
      .catch((error) =>
        setMessage({
          tone: "error",
          text: error instanceof Error ? error.message : "Could not load presets.",
        }),
      )
      .finally(() => setLoading(false));
  }, [open]);

  const canSave = state.filters.length > 0 || state.checks.length > 0;

  const downloadConfig = (configName: string, config: PresetConfig) => {
    const blob = new Blob([serializeConfigFile(configName, config)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = configFileName(configName);
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportCurrent = () => {
    const snapshot = useWorkspaceStore.getState();
    const configName = name.trim() || "Screening configuration";
    downloadConfig(configName, configFromWorkspace(snapshot));
    setMessage({
      tone: "success",
      text: `Exported “${configName}”. The dataset and results were not included.`,
    });
  };

  const handleExportPreset = (preset: ScreeningPreset) => {
    downloadConfig(preset.name, preset.config);
    setMessage({
      tone: "success",
      text: `Exported “${preset.name}”. The dataset and results were not included.`,
    });
  };

  const applyImportedConfig = (
    imported: ReturnType<typeof parseConfigFile>,
  ): boolean => {
    if (
      hasResults &&
      !window.confirm(
        "Import this configuration? The configuration changes, so existing results will be marked stale. Data and results are kept.",
      )
    ) {
      return false;
    }
    applyConfig(imported.config);
    setMessage({
      tone: "success",
      text: importMessage(
        imported.name,
        imported.config,
        useWorkspaceStore.getState().dataset?.columns ?? [],
      ),
    });
    return true;
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setImporting(true);
    setMessage(null);
    try {
      applyImportedConfig(parseConfigFile(await file.text()));
    } catch (error) {
      setMessage({
        tone: "error",
        text: error instanceof Error ? error.message : "Could not import the configuration.",
      });
    } finally {
      setImporting(false);
    }
  };

  const handlePasteConfig = () => {
    setMessage(null);
    try {
      if (applyImportedConfig(parseConfigFile(pastedConfig))) {
        setPastedConfig("");
      }
    } catch (error) {
      setMessage({
        tone: "error",
        text: error instanceof Error ? error.message : "Could not import the configuration.",
      });
    }
  };

  const handleCopyAiPrompt = async (mode: "edit" | "new") => {
    setAiMessage(null);
    try {
      const prompt = buildAiConfigurationPrompt(
        configFromWorkspace(useWorkspaceStore.getState()),
        aiRequest,
        mode,
      );
      await navigator.clipboard.writeText(prompt);
      setAiMessage({
        tone: "success",
        text:
          mode === "new"
            ? "New-configuration prompt copied. It starts from an empty configuration, so the chatbot will not reuse the current filters or checks."
            : "Edit prompt copied with the current configuration. Paste it into a chatbot, then paste the JSON it returns into the import box below.",
      });
    } catch {
      setAiMessage({
        tone: "error",
        text: "Clipboard access was denied. Check the browser clipboard permission for this extension and try again.",
      });
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const preset = await savePreset(name, useWorkspaceStore.getState());
      setPresets((current) => [preset, ...current]);
      setName("");
      setMessage({ tone: "success", text: `Saved preset “${preset.name}”.` });
    } catch (error) {
      setMessage({
        tone: "error",
        text: error instanceof Error ? error.message : "Could not save the preset.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleLoad = (preset: ScreeningPreset) => {
    if (
      hasResults &&
      !window.confirm(
        "Load this preset? The configuration changes, so existing results will be marked stale. Data and results are kept.",
      )
    ) {
      return;
    }
    applyPreset(preset);
    setMessage({
      tone: "success",
      text: `Loaded “${preset.name}”. Re-run pre-screening and the page run to apply it.`,
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Screening presets"
      subtitle="Save locally or export/import a portable JSON configuration. The dataset and results are never included."
      wide
    >
      <div className="settings-stack">
        <section className="settings-section">
          <div className="settings-heading">
            <DatabaseIcon size={20} />
            <div>
              <h3>Save, export, or import configurations</h3>
              <p>
                Configurations exclude the dataset and results. They also leave API connection
                settings alone. Column bindings travel by name, so they can follow a configuration
                to another dataset; any missing columns must be selected again.
              </p>
            </div>
          </div>
          <div className="preset-save-row">
            <Field label="Configuration name">
              <input
                className="input"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. Product pages, in stock"
                maxLength={80}
              />
            </Field>
            <Button
              variant="primary"
              onClick={() => void handleSave()}
              loading={saving}
              disabled={!name.trim() || !canSave}
            >
              <PlusIcon size={16} /> Save preset
            </Button>
          </div>
          <div className="button-row">
            <Button onClick={handleExportCurrent}>
              <DownloadIcon size={16} /> Export current configuration
            </Button>
            <Button
              onClick={() => fileInput.current?.click()}
              loading={importing}
            >
              <UploadIcon size={16} /> Import configuration
            </Button>
            <input
              ref={fileInput}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(event) => void handleImportFile(event)}
            />
          </div>
          <div className="paste-config">
            <Field
              label="Or paste configuration JSON"
              hint="Paste the JSON from an AI assistant or another workspace. A fenced ```json block from a chat UI is accepted."
            >
              <textarea
                className="textarea textarea--small"
                rows={4}
                value={pastedConfig}
                onChange={(event) => setPastedConfig(event.target.value)}
                placeholder={'{\n  "app": "url-sifter",\n  "kind": "configuration",\n  "version": 1,\n  "config": { ... }\n}'}
                spellCheck={false}
              />
            </Field>
            <div className="button-row">
              <Button
                onClick={handlePasteConfig}
                disabled={pastedConfig.trim().length === 0}
              >
                Apply pasted configuration
              </Button>
            </div>
          </div>
          {!canSave ? (
            <Callout tone="warning" title="Nothing to save yet">
              Add at least one row filter or page check before saving a preset.
            </Callout>
          ) : null}
          {message ? (
            <Callout
              tone={message.tone}
              title={message.tone === "success" ? "Presets" : "Problem"}
            >
              {message.text}
            </Callout>
          ) : null}
        </section>

        <section className="settings-section">
          <div className="settings-heading">
            <SparklesIcon size={20} />
            <div>
              <h3>Configure with an AI assistant</h3>
              <p>
                Copy a prompt containing the full configuration schema, instructions, and either the
                current configuration or an empty starting point. Use the edit prompt to change what
                you have, or the new prompt to build a fresh configuration without current filters
                and checks.
              </p>
            </div>
          </div>
          <Field
            label="What do you want to see?"
            hint="Describe the columns, row filters, page targets, checks, thresholds, or pass expressions you want. The button you choose decides whether the prompt starts from the current configuration or an empty one."
          >
            <textarea
              className="textarea textarea--small"
              rows={4}
              value={aiRequest}
              onChange={(event) => setAiRequest(event.target.value)}
              placeholder="e.g. Create a configuration that finds product pages where the item is in stock. Filter out non-product rows, then check the product overview for availability."
            />
          </Field>
          <div className="button-row">
            <Button variant="primary" onClick={() => void handleCopyAiPrompt("edit")}>
              <SparklesIcon size={16} /> Copy edit prompt (current state)
            </Button>
            <Button onClick={() => void handleCopyAiPrompt("new")}>
              <PlusIcon size={16} /> Copy new prompt (empty state)
            </Button>
          </div>
          <p className="subtle">
            The edit prompt carries the current configuration. The new prompt starts from an empty
            configuration so the chatbot does not copy current filters or checks. Both ask for one
            complete JSON configuration in a single code block that can be copied from the chat UI.
            Paste that JSON into the import box above, or save it as a file and import it.
          </p>
          {aiMessage ? (
            <Callout
              tone={aiMessage.tone}
              title={aiMessage.tone === "success" ? "AI prompt" : "Problem"}
            >
              {aiMessage.text}
            </Callout>
          ) : null}
        </section>

        <section className="settings-section">
          <div className="settings-heading">
            <DatabaseIcon size={20} />
            <div>
              <h3>Saved presets</h3>
              <p>Presets are stored locally in this browser.</p>
            </div>
            <Badge>{presets.length}</Badge>
          </div>
          {loading ? (
            <p className="subtle">Loading presets…</p>
          ) : presets.length === 0 ? (
            <div className="subtle-panel">
              No presets yet. Configure the stages you want, then save them here.
            </div>
          ) : (
            <div className="preset-list">
              {presets.map((preset) => (
                <div className="preset-card" key={preset.id}>
                  <div>
                    <strong>{preset.name}</strong>
                    <p className="subtle">
                      {preset.config.filters.length} filter
                      {preset.config.filters.length === 1 ? "" : "s"} ·{" "}
                      {preset.config.targets.length} target
                      {preset.config.targets.length === 1 ? "" : "s"} ·{" "}
                      {preset.config.checks.length} page check
                      {preset.config.checks.length === 1 ? "" : "s"} ·{" "}
                      {preset.config.contexts?.length ?? 0} context
                      {preset.config.contexts?.length === 1 ? "" : "s"} ·{" "}
                      {preset.config.pageExpressions?.length
                        ? `${preset.config.pageExpressions.length} page expression${preset.config.pageExpressions.length === 1 ? "" : "s"}`
                        : preset.config.pageRule?.expression.trim()
                          ? "custom page rule"
                          : "all checks pass"}
                    </p>
                    <p className="subtle">
                      Saved {new Date(preset.updatedAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="button-row">
                    <Button size="sm" onClick={() => handleLoad(preset)}>
                      Load
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleExportPreset(preset)}
                    >
                      <DownloadIcon size={14} /> Export
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => {
                        if (!window.confirm(`Delete preset “${preset.name}”?`)) return;
                        void deletePreset(preset.id).then(() =>
                          setPresets((current) =>
                            current.filter((item) => item.id !== preset.id),
                          ),
                        );
                      }}
                    >
                      <TrashIcon size={14} /> Delete
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </Modal>
  );
}

function importMessage(name: string, config: PresetConfig, columns: string[]): string {
  if (columns.length === 0) {
    return `Imported “${name}”. Add a dataset; its URL and filter columns will be matched by name, and any missing ones can be selected again.`;
  }

  const missingUrl = Boolean(
    config.urlColumnName && !columns.includes(config.urlColumnName),
  );
  const missingFilterColumns = config.filters.filter(
    (filter) => filter.columnName && !columns.includes(filter.columnName),
  ).length;
  if (missingUrl || missingFilterColumns > 0) {
    const parts = [
      missingUrl ? "the URL column" : "",
      missingFilterColumns > 0
        ? `${missingFilterColumns} filter column${missingFilterColumns === 1 ? "" : "s"}`
        : "",
    ].filter(Boolean);
    return `Imported “${name}”. Re-select ${parts.join(" and ")} for this dataset.`;
  }

  return `Imported “${name}”. Its URL and filter columns matched this dataset.`;
}
