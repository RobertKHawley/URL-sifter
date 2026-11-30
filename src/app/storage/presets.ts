import { PRESET_STORE } from "../../shared/constants";
import type { ScreeningPreset, WorkspaceData } from "../../shared/types";
import { configFromWorkspace } from "../model/configFile";
import { idbDelete, idbGetAll, idbPut } from "./db";

export async function listPresets(): Promise<ScreeningPreset[]> {
  const presets = await idbGetAll<ScreeningPreset>(PRESET_STORE);
  return presets
    .filter(isPreset)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function savePreset(name: string, data: WorkspaceData): Promise<ScreeningPreset> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Give the preset a name.");
  if (trimmed.length > 80) throw new Error("Preset names are limited to 80 characters.");

  const now = Date.now();
  const preset: ScreeningPreset = {
    id: makePresetId(),
    name: trimmed,
    createdAt: now,
    updatedAt: now,
    config: configFromWorkspace(data),
  };
  await idbPut(PRESET_STORE, undefined, preset);
  return preset;
}

export async function deletePreset(id: string): Promise<void> {
  await idbDelete(PRESET_STORE, id);
}

function makePresetId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `preset_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `preset_${Date.now().toString(36)}`;
}

function isPreset(value: unknown): value is ScreeningPreset {
  if (!value || typeof value !== "object") return false;
  const preset = value as Partial<ScreeningPreset>;
  return (
    typeof preset.id === "string" &&
    typeof preset.name === "string" &&
    typeof preset.createdAt === "number" &&
    typeof preset.updatedAt === "number" &&
    Boolean(preset.config) &&
    Array.isArray(preset.config?.filters) &&
    Array.isArray(preset.config?.targets) &&
    Array.isArray(preset.config?.checks)
  );
}
