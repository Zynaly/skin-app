// The assistant pipeline: emergency check → retrieve textbook passages → build prompt → ask the
// model → enforce the grounding rules. Dependencies are injected, so this is testable in Node and
// the same steps run either as plain functions or composed into a LangChain RunnableSequence.

import type { ChatMessage } from '../../types';
import {
  buildUserPrompt,
  detectEmergency,
  EMERGENCY_REPLY,
  finalizeAnswer,
  retrievalQuery,
  SYSTEM_PROMPT,
  type Passage,
  type RawAnswer,
  type ScanContext,
} from './prompt';

export interface Deps {
  /** Textbook passages for a query; `[]` when no knowledge base is installed or retrieval fails. */
  retrieve(query: string): Promise<Passage[]>;
  generate(system: string, user: string): Promise<RawAnswer>;
}

export interface Input {
  question: string;
  scan?: ScanContext;
  history: Pick<ChatMessage, 'role' | 'text'>[];
}

export interface State extends Input {
  passages: Passage[];
  user?: string;
  raw?: RawAnswer;
}

export const steps = {
  retrieve: async (deps: Deps, s: State): Promise<State> => ({ ...s, passages: await deps.retrieve(retrievalQuery(s.question, s.scan)) }),
  prompt: (s: State): State => ({ ...s, user: buildUserPrompt(s) }),
  model: async (deps: Deps, s: State): Promise<State> => ({ ...s, raw: await deps.generate(SYSTEM_PROMPT, s.user!) }),
  finalize: (s: State): Omit<ChatMessage, 'id' | 'role' | 'createdAt'> => {
    const f = finalizeAnswer(s.raw!, s.passages);
    return { text: f.text, bullets: f.bullets, medications: f.medications, references: f.references, grounded: f.grounded, urgent: f.urgent };
  },
};

/** Answer immediately, without any network call, when the user describes an emergency. */
export function emergencyAnswer(question: string): Omit<ChatMessage, 'id' | 'role' | 'createdAt'> | null {
  const kind = detectEmergency(question);
  return kind ? { ...EMERGENCY_REPLY[kind], urgent: true, grounded: false } : null;
}

export async function answerPlain(deps: Deps, input: Input): Promise<Omit<ChatMessage, 'id' | 'role' | 'createdAt'>> {
  const emergency = emergencyAnswer(input.question);
  if (emergency) return emergency;
  let s: State = { ...input, passages: [] };
  s = await steps.retrieve(deps, s);
  s = steps.prompt(s);
  s = await steps.model(deps, s);
  return steps.finalize(s);
}
