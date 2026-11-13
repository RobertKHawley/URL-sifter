import { useEffect, useState } from "react";
import type { ModelInfo } from "../../shared/jev";
import { testTypeSafeConnection } from "../api/connection";
import { useWorkspaceStore } from "../state/workspaceStore";
import { clearApiKey, saveApiKey } from "../storage/apiKey";
import { clearLinkCache, getLinkCacheCount } from "../storage/linkCache";
import {
  clearSelectorCache,
  getSelectorCacheCount,
} from "../storage/selectorCache";
import { KeyIcon, RefreshIcon, ShieldIcon, TrashIcon } from "./icons";
import { Badge, Button, Callout, Field, Modal } from "./ui";

export function SettingsDialog({
  open,
  onClose,
  hasApiKey,
  onApiKeyChange,
}: {
  open: boolean;
  onClose: () => void;
  hasApiKey: boolean;
  onApiKeyChange: (value: boolean) => void;
}) {
  const settings = useWorkspaceStore((state) => state.settings);
  const updateSettings = useWorkspaceStore((state) => state.updateSettings);
  const [keyInput, setKeyInput] = useState("");
  const [replaceKey, setReplaceKey] = useState(!hasApiKey);
  const [showKey, setShowKey] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [models, setModels] = useState<ModelInfo[] | null>(null);
  const [cacheCount, setCacheCount] = useState(0);
  const [linkCacheCount, setLinkCacheCount] = useState(0);

  useEffect(() => {
    if (!open) return;
    setReplaceKey(!hasApiKey);
    setMessage(null);
    setModels(null);
    getSelectorCacheCount()
      .then(setCacheCount)
      .catch(() => setCacheCount(0));
    getLinkCacheCount()
      .then(setLinkCacheCount)
      .catch(() => setLinkCacheCount(0));
  }, [open, hasApiKey]);

  const handleSave = async () => {
    setSaving(true);
    setMessage(null);
    try {
      await saveApiKey(keyInput);
      onApiKeyChange(true);
      setKeyInput("");
      setReplaceKey(false);
      setMessage({ tone: "success", text: "API key encrypted and saved in this browser." });
    } catch (error) {
      setMessage({
        tone: "error",
        text: error instanceof Error ? error.message : "Could not save the API key.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    if (!window.confirm("Remove the saved TypeSafe API key?")) return;
    setMessage(null);
    try {
      await clearApiKey();
      onApiKeyChange(false);
      setReplaceKey(true);
      setMessage({ tone: "success", text: "API key removed." });
    } catch (error) {
      setMessage({
        tone: "error",
        text: error instanceof Error ? error.message : "Could not remove the API key.",
      });
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setMessage(null);
    setModels(null);
    try {
      const result = await testTypeSafeConnection({
        apiKey: keyInput || undefined,
        baseUrl: settings.baseUrl,
        model: settings.model,
      });
      setModels(result.models);
      setMessage({
        tone: "success",
        text: result.modelFound
          ? `Connected. ${settings.model} is available.`
          : `Connected. The account does not list “${settings.model}” in its model list; requests may still work with a versioned ID.`,
      });
    } catch (error) {
      setMessage({
        tone: "error",
        text: error instanceof Error ? error.message : "Could not reach TypeSafe.",
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Settings"
      subtitle="TypeSafe connection, encryption, and local data."
      wide
    >
      <div className="settings-stack">
        <section className="settings-section">
          <div className="settings-heading">
            <KeyIcon size={20} />
            <div>
              <h3>TypeSafe / Jev</h3>
              <p>The extension calls POST /v1/systemone directly from this extension page.</p>
            </div>
          </div>

          <div className="form-grid form-grid--2">
            <Field label="Base URL" hint="Default: https://api.typesafe.ai">
              <input
                className="input"
                value={settings.baseUrl}
                onChange={(event) => updateSettings({ baseUrl: event.target.value })}
                spellCheck={false}
              />
            </Field>
            <Field label="Model" hint="jev-latest tracks the newest stable Jev release.">
              <input
                className="input"
                value={settings.model}
                onChange={(event) => updateSettings({ model: event.target.value })}
                spellCheck={false}
              />
            </Field>
          </div>

          {hasApiKey && !replaceKey ? (
            <div className="saved-key">
              <div>
                <Badge tone="good">
                  <ShieldIcon size={12} /> API key saved
                </Badge>
                <p className="subtle">
                  AES-GCM ciphertext is stored in <code>chrome.storage.local</code>. The non-extractable
                  encryption key lives in IndexedDB.
                </p>
              </div>
              <div className="button-row">
                <Button onClick={() => setReplaceKey(true)}>Replace key</Button>
                <Button variant="danger" onClick={() => void handleRemove()}>
                  <TrashIcon size={15} /> Remove
                </Button>
              </div>
            </div>
          ) : (
            <>
              <Field
                label="API key"
                hint="The plaintext key exists only in memory while requests are running."
              >
                <div className="key-input">
                  <input
                    className="input"
                    type={showKey ? "text" : "password"}
                    value={keyInput}
                    onChange={(event) => setKeyInput(event.target.value)}
                    placeholder="Paste your TypeSafe API key"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <label className="show-key">
                    <input
                      type="checkbox"
                      checked={showKey}
                      onChange={(event) => setShowKey(event.target.checked)}
                    />
                    Show
                  </label>
                </div>
              </Field>
              <div className="button-row">
                <Button variant="primary" onClick={() => void handleSave()} loading={saving} disabled={!keyInput.trim()}>
                  Save encrypted key
                </Button>
                {hasApiKey ? (
                  <Button variant="ghost" onClick={() => setReplaceKey(false)}>
                    Cancel
                  </Button>
                ) : null}
              </div>
            </>
          )}

          <div className="button-row">
            <Button onClick={() => void handleTest()} loading={testing}>
              <RefreshIcon size={16} /> Test connection
            </Button>
          </div>

          {message ? (
            <Callout tone={message.tone} title={message.tone === "success" ? "Connection" : "Problem"}>
              {message.text}
            </Callout>
          ) : null}

          {models ? (
            <div className="model-list">
              <span className="payload-label">Available models</span>
              <ul>
                {models.map((model) => (
                  <li key={model.name}>
                    <code>{model.name}</code>
                    <span className="subtle">{model.description}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>

        <section className="settings-section">
          <div className="settings-heading">
            <ShieldIcon size={20} />
            <div>
              <h3>Selector cache</h3>
              <p>
                Cached CSS selectors are keyed by host, page-structure fingerprint, and target
                description. They are validated on every visit.
              </p>
            </div>
          </div>
          <div className="saved-key">
            <div>
              <strong>{cacheCount.toLocaleString()} cached selectors</strong>
              <p className="subtle">Stored locally in <code>chrome.storage.local</code>.</p>
            </div>
            <Button
              variant="danger"
              onClick={() => {
                if (!window.confirm("Clear all cached CSS selectors?")) return;
                void clearSelectorCache().then(() => setCacheCount(0));
              }}
              disabled={cacheCount === 0}
            >
              <TrashIcon size={15} /> Clear cache
            </Button>
          </div>
        </section>

        <section className="settings-section">
          <div className="settings-heading">
            <ShieldIcon size={20} />
            <div>
              <h3>Link cache</h3>
              <p>
                Stores whether a link was previously filtered out, matched, or skipped. Choose in
                the pre-screen step whether cached outcomes are reused.
              </p>
            </div>
          </div>
          <div className="saved-key">
            <div>
              <strong>{linkCacheCount.toLocaleString()} cached links</strong>
              <p className="subtle">Stored locally in IndexedDB.</p>
            </div>
            <Button
              variant="danger"
              onClick={() => {
                if (!window.confirm("Clear every cached link outcome?")) return;
                void clearLinkCache().then(() => setLinkCacheCount(0));
              }}
              disabled={linkCacheCount === 0}
            >
              <TrashIcon size={15} /> Clear link cache
            </Button>
          </div>
        </section>

        <section className="settings-section">
          <div className="settings-heading">
            <ShieldIcon size={20} />
            <div>
              <h3>Data and privacy</h3>
              <p>No telemetry, analytics, or remote logging.</p>
            </div>
          </div>
          <ul className="privacy-list">
            <li>
              TSV cell values and extracted page text are sent to the TypeSafe endpoint configured
              above for Jev judgments.
            </li>
            <li>
              API keys are encrypted at rest with AES-GCM. The browser holds a non-extractable key in
              IndexedDB, so another website cannot read the key material.
            </li>
            <li>
              Results, the TSV source, cached selectors, link outcomes, and presets stay in this
              browser. Exported TSV/JSON files are created locally.
            </li>
            <li>
              The runner visits URLs from your data. Add a delay and only run this against sources you
              are allowed to access.
            </li>
          </ul>
        </section>
      </div>
    </Modal>
  );
}
