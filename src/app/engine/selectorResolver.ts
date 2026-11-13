import type { JevClient } from "../../api/jev";
import {
  CHOICE_UNCERTAIN_MIN_TOP,
  EXISTS_NO_THRESHOLD,
  EXISTS_YES_THRESHOLD,
  SELECTOR_TOP_CANDIDATES,
} from "../../shared/constants";
import type { ChoiceAnswer, NoulAnswer } from "../../shared/jev";
import { buildSelectorQuestionPlan } from "../../shared/questions";
import type {
  CandidateSummary,
  PreparedPage,
  TargetSpec,
} from "../../shared/types";

export interface SelectorResolution {
  targetId: string;
  status: "resolved" | "not_found";
  selectorCandidates: string[];
  existsProbability?: number;
  choiceProbability?: number;
  note?: string;
}

export interface SelectorResolutionResult {
  resolutions: Record<string, SelectorResolution>;
  request: unknown;
  response: unknown;
  model?: string;
  usage?: { input_tokens: number; output_tokens: number };
}

export async function resolveSelectorsWithJev(input: {
  client: JevClient;
  targets: TargetSpec[];
  candidates: CandidateSummary[];
  page: PreparedPage;
  signal: AbortSignal;
}): Promise<SelectorResolutionResult> {
  const { client, targets, candidates, page, signal } = input;
  const plan = buildSelectorQuestionPlan(targets, candidates, {
    title: page.title,
    url: page.url,
  });
  const { request, response } = await client.ask(plan.state, plan.questions, signal);
  const resolutions: Record<string, SelectorResolution> = {};

  for (const target of targets) {
    const choiceKey = plan.choiceKeys[target.id];
    const existsKey = plan.existsKeys[target.id];
    const choice = choiceKey ? (response.answers[choiceKey] as ChoiceAnswer | undefined) : undefined;
    const exists = existsKey ? (response.answers[existsKey] as NoulAnswer | undefined) : undefined;
    const existsProbability = exists?.noul;

    if (!choice || choice.type !== "choice" || existsProbability === undefined) {
      resolutions[target.id] = {
        targetId: target.id,
        status: "not_found",
        selectorCandidates: [],
        note: "Jev did not return a usable selector answer.",
      };
      continue;
    }

    const ranked = Object.entries(choice.probabilities)
      .filter(([id]) => candidates.some((candidate) => candidate.id === id))
      .sort((a, b) => b[1] - a[1]);
    const topProbability = ranked[0]?.[1] ?? 0;
    const candidateMap = new Map(candidates.map((candidate) => [candidate.id, candidate]));
    const choiceProbability = choice.probabilities[choice.choice];

    const useChoice =
      existsProbability >= EXISTS_YES_THRESHOLD ||
      (existsProbability > EXISTS_NO_THRESHOLD && topProbability >= CHOICE_UNCERTAIN_MIN_TOP);

    if (!useChoice || ranked.length === 0) {
      resolutions[target.id] = {
        targetId: target.id,
        status: "not_found",
        selectorCandidates: [],
        existsProbability,
        choiceProbability,
        note:
          existsProbability <= EXISTS_NO_THRESHOLD
            ? "Jev did not find a candidate containing this target."
            : "Jev was uncertain about which region contains this target.",
      };
      continue;
    }

    const selectorCandidates: string[] = [];
    for (const [id] of ranked.slice(0, SELECTOR_TOP_CANDIDATES)) {
      const candidate = candidateMap.get(id);
      if (candidate?.selector) selectorCandidates.push(candidate.selector);
    }
    if (choice.choice && candidateMap.has(choice.choice)) {
      const topSelector = candidateMap.get(choice.choice)?.selector;
      if (topSelector) {
        const withoutTop = selectorCandidates.filter((selector) => selector !== topSelector);
        selectorCandidates.splice(0, selectorCandidates.length, topSelector, ...withoutTop);
      }
    }

    resolutions[target.id] = {
      targetId: target.id,
      status: selectorCandidates.length > 0 ? "resolved" : "not_found",
      selectorCandidates: [...new Set(selectorCandidates)].slice(0, SELECTOR_TOP_CANDIDATES),
      existsProbability,
      choiceProbability,
      note:
        existsProbability >= EXISTS_YES_THRESHOLD
          ? undefined
          : "Jev was somewhat uncertain; the top candidate was used.",
    };
  }

  return {
    resolutions,
    request,
    response,
    model: response.model,
    usage: response.usage,
  };
}
