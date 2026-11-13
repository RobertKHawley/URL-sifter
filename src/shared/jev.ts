export type JevEntry = string | Record<string, unknown> | unknown[];

export interface NoulCriteria {
  true?: JevEntry;
  false?: JevEntry;
}

export interface NoulQuestion {
  type: "noul";
  instructions?: JevEntry | null;
  criteria?: NoulCriteria | null;
}

export interface ChoiceQuestion {
  type: "choice";
  instructions?: JevEntry | null;
  criteria: Record<string, JevEntry | null>;
}

export type JevQuestion = NoulQuestion | ChoiceQuestion;

export type JevQuestions = Record<string, JevQuestion>;

export interface NoulAnswer {
  type: "noul";
  noul: number;
}

export interface ChoiceAnswer {
  type: "choice";
  choice: string;
  confidence: number;
  probabilities: Record<string, number>;
}

export type JevAnswer = NoulAnswer | ChoiceAnswer;

export interface JevUsage {
  input_tokens: number;
  output_tokens: number;
}

export interface SystemOneRequest {
  model: string;
  state: unknown;
  questions: JevQuestions;
}

export interface SystemOneResponse {
  model: string;
  answers: Record<string, JevAnswer>;
  usage: JevUsage;
}

export interface ModelInfo {
  name: string;
  description: string;
  release_date: string;
}

export interface ModelsResponse {
  models: ModelInfo[];
}
