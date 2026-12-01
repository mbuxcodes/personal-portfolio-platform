/**
 * Interactive prompts for the operations tool (M4.4, TD-034).
 *
 * A secret is read key by key from a terminal in raw mode, and nothing is echoed. The terminal
 * itself shows no characters in raw mode, so a password never appears on screen, in a scrollback
 * copy of the prompt, or in the output of a command that wraps the tool. Input that is not a
 * terminal (a pipe, a file, a here-string) is refused, because a secret that arrives that way was
 * typed into a command line first, and from there it reaches the shell history.
 */

/** The person gave up: Ctrl+C, Ctrl+D on an empty line, or the input ended. */
export class PromptCancelledError extends Error {
  constructor() {
    super('The prompt was cancelled');
    this.name = 'PromptCancelledError';
  }
}

export interface Prompter {
  /** Whether the input is a terminal that can read a secret without echo. */
  readonly isInteractive: boolean;
  /** Asks a question and shows what is typed. Resolves with the line, without the line break. */
  ask(question: string): Promise<string>;
  /** Asks a question and shows nothing of what is typed. */
  askSecret(question: string): Promise<string>;
}

/** What the prompts need of standard input. A real `process.stdin` has all of it on a terminal. */
export interface TerminalInput {
  readonly isTTY?: boolean;
  setRawMode?(mode: boolean): unknown;
  setEncoding(encoding: BufferEncoding): unknown;
  resume(): unknown;
  pause(): unknown;
  on(event: 'data', listener: (chunk: string | Buffer) => void): unknown;
  on(event: 'end' | 'close', listener: () => void): unknown;
  off(event: 'data', listener: (chunk: string | Buffer) => void): unknown;
  off(event: 'end' | 'close', listener: () => void): unknown;
}

export interface TerminalOutput {
  write(text: string): unknown;
}

const CTRL_C = '\u0003';
const CTRL_D = '\u0004';
const BACKSPACE = '\u0008';
const DELETE = '\u007f';
const ESCAPE = '\u001b';

const isControl = (character: string): boolean => character < ' ' || character === DELETE;

/** The last character of an escape sequence such as `ESC [ A` (an arrow key) is a letter or `~`. */
const endsEscapeSequence = (character: string): boolean => /[A-Za-z~]/.test(character);

export function createTerminalPrompter(input: TerminalInput, output: TerminalOutput): Prompter {
  const isInteractive = input.isTTY === true && typeof input.setRawMode === 'function';

  function readLine(question: string, shouldEcho: boolean): Promise<string> {
    if (!isInteractive) return Promise.reject(new PromptCancelledError());

    return new Promise<string>((resolve, reject) => {
      // Characters are kept as whole code points, so one backspace removes one visible character.
      const typed: string[] = [];
      let inEscapeSequence = false;

      output.write(question);
      input.setRawMode?.(true);
      input.setEncoding('utf8');
      input.resume();

      const finish = (): void => {
        input.off('data', onData);
        input.off('end', onEnd);
        input.off('close', onEnd);
        input.setRawMode?.(false);
        input.pause();
        output.write('\n');
      };

      const onEnd = (): void => {
        finish();
        reject(new PromptCancelledError());
      };

      const onData = (chunk: string | Buffer): void => {
        for (const character of chunk.toString()) {
          if (inEscapeSequence) {
            // `ESC [` and `ESC O` open a sequence. Its last letter closes it.
            if (character !== '[' && character !== 'O' && endsEscapeSequence(character)) {
              inEscapeSequence = false;
            }
            continue;
          }
          if (character === ESCAPE) {
            inEscapeSequence = true;
            continue;
          }
          if (character === '\r' || character === '\n') {
            finish();
            resolve(typed.join(''));
            return;
          }
          if (character === CTRL_C || (character === CTRL_D && typed.length === 0)) {
            finish();
            reject(new PromptCancelledError());
            return;
          }
          if (character === BACKSPACE || character === DELETE) {
            if (typed.pop() !== undefined && shouldEcho) output.write('\b \b');
            continue;
          }
          if (isControl(character)) continue;
          typed.push(character);
          if (shouldEcho) output.write(character);
        }
      };

      input.on('data', onData);
      input.on('end', onEnd);
      input.on('close', onEnd);
    });
  }

  return {
    isInteractive,
    ask: (question) => readLine(question, true),
    askSecret: (question) => readLine(question, false),
  };
}
