import { useRef, useState } from "react";
import type { ChangeEvent } from "react";
import {
  MAX_CONTEXT_ENTRIES,
  MAX_CONTEXT_ENTRY_CHARS,
} from "../../shared/constants";
import { useWorkspaceStore } from "../state/workspaceStore";
import { DatabaseIcon, PlusIcon, TrashIcon, UploadIcon } from "./icons";
import { Badge, Button, Callout, Field } from "./ui";

export function ContextLibrarySection() {
  const contexts = useWorkspaceStore((state) => state.contexts);
  const addContext = useWorkspaceStore((state) => state.addContext);
  const updateContext = useWorkspaceStore((state) => state.updateContext);
  const removeContext = useWorkspaceStore((state) => state.removeContext);
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editText, setEditText] = useState("");
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(
    null,
  );
  const fileInput = useRef<HTMLInputElement>(null);

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setMessage(null);
    try {
      const content = await file.text();
      if (!content.trim()) {
        setMessage({ tone: "error", text: "That file is empty." });
        return;
      }
      if (content.length > MAX_CONTEXT_ENTRY_CHARS) {
        setMessage({
          tone: "error",
          text: `Context files are limited to ${MAX_CONTEXT_ENTRY_CHARS.toLocaleString()} characters.`,
        });
        return;
      }
      setText(content);
      if (!name.trim()) {
        setName(file.name.replace(/\.[^.]+$/, "").slice(0, 80) || "Uploaded context");
      }
      setMessage({
        tone: "success",
        text: `Loaded ${file.name}. Review the name and text, then add it to the library.`,
      });
    } catch (error) {
      setMessage({
        tone: "error",
        text: error instanceof Error ? error.message : "Could not read that file.",
      });
    }
  };

  const handleAdd = () => {
    setMessage(null);
    if (!name.trim()) {
      setMessage({ tone: "error", text: "Give this context a name." });
      return;
    }
    if (!text.trim()) {
      setMessage({ tone: "error", text: "Paste or upload context text first." });
      return;
    }
    if (contexts.length >= MAX_CONTEXT_ENTRIES) {
      setMessage({
        tone: "error",
        text: `The context library is limited to ${MAX_CONTEXT_ENTRIES} entries.`,
      });
      return;
    }
    addContext({ name, text });
    setName("");
    setText("");
    setMessage({ tone: "success", text: "Added to the context library." });
  };

  const beginEdit = (id: string) => {
    const entry = contexts.find((candidate) => candidate.id === id);
    if (!entry) return;
    setEditingId(id);
    setEditName(entry.name);
    setEditText(entry.text);
    setMessage(null);
  };

  const saveEdit = () => {
    if (!editingId) return;
    if (!editName.trim() || !editText.trim()) {
      setMessage({ tone: "error", text: "A context needs both a name and text." });
      return;
    }
    updateContext(editingId, { name: editName, text: editText });
    setEditingId(null);
    setMessage({ tone: "success", text: "Context updated. Existing results are now stale." });
  };

  return (
    <section className="settings-section">
      <div className="settings-heading">
        <DatabaseIcon size={20} />
        <div>
          <h3>Context library</h3>
          <p>
            Reusable reference text for row filters and page checks. Add it once here, then choose
            one or more entries in a question’s Context field. Context travels with presets and
            portable configurations.
          </p>
        </div>
        <Badge>{contexts.length}</Badge>
      </div>

      <div className="form-grid form-grid--2">
        <Field label="Context name" hint="Used only to identify the entry in the UI.">
          <input
            className="input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Company policy, Ideal customer profile"
            maxLength={80}
          />
        </Field>
        <div className="context-upload">
          <span className="field-label">Upload text</span>
          <Button onClick={() => fileInput.current?.click()}>
            <UploadIcon size={16} /> Choose a text or Markdown file
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".txt,.md,.markdown,.text,text/plain,text/markdown"
            hidden
            onChange={(event) => void handleUpload(event)}
          />
        </div>
      </div>

      <Field
        label="Context text"
        hint="Paste reference material, policy text, a profile, or notes. It is sent only with questions that select it."
      >
        <textarea
          className="textarea textarea--small"
          rows={5}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Paste the reference material here, or upload a file above."
          maxLength={MAX_CONTEXT_ENTRY_CHARS}
        />
      </Field>

      <div className="button-row">
        <Button
          variant="primary"
          onClick={handleAdd}
          disabled={!name.trim() || !text.trim() || contexts.length >= MAX_CONTEXT_ENTRIES}
        >
          <PlusIcon size={16} /> Add context
        </Button>
        <span className="subtle">
          {text.length.toLocaleString()} / {MAX_CONTEXT_ENTRY_CHARS.toLocaleString()} characters
        </span>
      </div>

      {contexts.length === 0 ? (
        <div className="subtle-panel">
          No saved contexts yet. Questions can still use typed context or no context.
        </div>
      ) : (
        <div className="preset-list">
          {contexts.map((entry) => (
            <div className="preset-card context-card" key={entry.id}>
              {editingId === entry.id ? (
                <div className="context-edit">
                  <Field label="Context name">
                    <input
                      className="input"
                      value={editName}
                      onChange={(event) => setEditName(event.target.value)}
                      maxLength={80}
                    />
                  </Field>
                  <Field label="Context text">
                    <textarea
                      className="textarea textarea--small"
                      rows={5}
                      value={editText}
                      onChange={(event) => setEditText(event.target.value)}
                      maxLength={MAX_CONTEXT_ENTRY_CHARS}
                    />
                  </Field>
                  <div className="button-row">
                    <Button size="sm" variant="primary" onClick={saveEdit}>
                      Save context
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <div>
                    <strong>{entry.name}</strong>
                    <p className="subtle">
                      {entry.text.length.toLocaleString()} characters · updated{" "}
                      {new Date(entry.updatedAt).toLocaleString()}
                    </p>
                    <p className="context-preview">{preview(entry.text)}</p>
                  </div>
                  <div className="button-row">
                    <Button size="sm" variant="ghost" onClick={() => beginEdit(entry.id)}>
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => {
                        if (
                          !window.confirm(
                            `Delete context “${entry.name}”? Questions that use it will stop using it.`,
                          )
                        ) {
                          return;
                        }
                        removeContext(entry.id);
                        setMessage({ tone: "success", text: "Context removed." });
                      }}
                    >
                      <TrashIcon size={14} /> Delete
                    </Button>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {message ? (
        <Callout tone={message.tone} title={message.tone === "success" ? "Context library" : "Problem"}>
          {message.text}
        </Callout>
      ) : null}
    </section>
  );
}

function preview(text: string): string {
  const flattened = text.replace(/\s+/g, " ").trim();
  return flattened.length > 240 ? `${flattened.slice(0, 240)}…` : flattened;
}
