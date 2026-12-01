import { PromptCancelledError, type Prompter } from '../src/terminal-prompts.js';

export interface AskedQuestion {
  question: string;
  /** True when the question was asked through `askSecret`, so nothing typed was shown. */
  secret: boolean;
}

export interface ScriptedPrompter extends Prompter {
  /** Every question asked, in order. */
  readonly asked: AskedQuestion[];
}

/**
 * A prompter that answers from a list, in order, and records each question and whether it asked for
 * a secret. When the answers run out it behaves as a person who pressed Ctrl+C. An answer that is
 * an `Error` is thrown instead, to show how the tool treats a prompt that fails.
 */
export function createScriptedPrompter(
  answers: readonly (string | Error)[],
  options: { isInteractive?: boolean } = {},
): ScriptedPrompter {
  const remaining = [...answers];
  const asked: AskedQuestion[] = [];

  const next = (question: string, secret: boolean): Promise<string> => {
    asked.push({ question, secret });
    const answer = remaining.shift();
    if (answer === undefined) return Promise.reject(new PromptCancelledError());
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  };

  return {
    isInteractive: options.isInteractive ?? true,
    asked,
    ask: (question) => next(question, false),
    askSecret: (question) => next(question, true),
  };
}
