import { useEffect, useState } from "react";
import type { ScreeningPreset } from "../../shared/types";
import { useWorkspaceStore } from "../state/workspaceStore";
import { deletePreset, listPresets, savePreset } from "../storage/presets";
import { DatabaseIcon, PlusIcon, TrashIcon } from "./icons";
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
  const [presets, setPresets] = useState<ScreeningPreset[]>([]);
  const [name, setName] = useState("");
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!open) return;
    setMessage(null);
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
      subtitle="Save all stages together: URL column, dedupe, filters, pass rules, targets, checks, and run behavior."
      wide
    >
      <div className="settings-stack">
        <section className="settings-section">
          <div className="settings-heading">
            <DatabaseIcon size={20} />
            <div>
              <h3>Save the current configuration</h3>
              <p>
                The dataset and results are not included. API connection settings are kept from
                the current workspace.
              </p>
            </div>
          </div>
          <div className="preset-save-row">
            <Field label="Preset name">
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
                      {preset.config.pageRule.expression.trim() ? "custom page rule" : "all checks pass"}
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
