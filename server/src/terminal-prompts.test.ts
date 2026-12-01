import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import {
  createTerminalPrompter,
  PromptCancelledError,
  type TerminalInput,
} from './terminal-prompts.js';

/** A terminal input that records how it was switched, and an output that records what is shown. */
function fakeTerminal(options: { isTTY?: boolean; withRawMode?: boolean } = {}) {
  const emitter = new EventEmitter();
  const modes: boolean[] = [];
  const state = { paused: true };
  const input = Object.assign(emitter, {
    isTTY: options.isTTY ?? true,
    setEncoding: () => undefined,
    resume: () => {
      state.paused = false;
    },
    pause: () => {
      state.paused = true;
    },
    ...(options.withRawMode === false
      ? {}
      : {
          setRawMode: (mode: boolean) => {
            modes.push(mode);
          },
        }),
  }) as unknown as TerminalInput & EventEmitter;

  let shown = '';
  const output = {
    write: (text: string) => {
      shown += text;
    },
  };
  return {
    input,
    output,
    modes,
    state,
    shown: () => shown,
    type: (text: string) => input.emit('data', text),
  };
}

const SECRET = 'Canary-Passw0rd-XYZ-98765';

describe('terminal prompter: secrets', () => {
  it('reads a secret without echoing any character of it', async () => {
    const terminal = fakeTerminal();
    const prompter = createTerminalPrompter(terminal.input, terminal.output);

    const pending = prompter.askSecret('Password: ');
    terminal.type(SECRET);
    terminal.type('\r');

    await expect(pending).resolves.toBe(SECRET);
    expect(terminal.shown()).toBe('Password: \n');
    expect(terminal.shown()).not.toContain(SECRET.slice(0, 3));
  });

  it('does not echo the editing of a secret either, so its length is not shown', async () => {
    const terminal = fakeTerminal();
    const prompter = createTerminalPrompter(terminal.input, terminal.output);

    const pending = prompter.askSecret('Password: ');
    terminal.type('abcd\u007f\u007fxy\r');

    await expect(pending).resolves.toBe('abxy');
    expect(terminal.shown()).toBe('Password: \n');
  });

  it('switches the terminal to raw mode for the prompt and back afterwards', async () => {
    const terminal = fakeTerminal();
    const prompter = createTerminalPrompter(terminal.input, terminal.output);

    const pending = prompter.askSecret('Password: ');
    expect(terminal.modes).toEqual([true]);
    expect(terminal.state.paused).toBe(false);
    terminal.type('secret-value\r');
    await pending;

    expect(terminal.modes).toEqual([true, false]);
    expect(terminal.state.paused).toBe(true);
    expect(terminal.input.listenerCount('data')).toBe(0);
    expect(terminal.input.listenerCount('end')).toBe(0);
  });

  it('accepts a secret that arrives in several pieces, as a paste or a slow typist sends it', async () => {
    const terminal = fakeTerminal();
    const prompter = createTerminalPrompter(terminal.input, terminal.output);

    const pending = prompter.askSecret('Password: ');
    terminal.type('correct horse ');
    terminal.type('battery staple');
    terminal.type('\r');

    await expect(pending).resolves.toBe('correct horse battery staple');
  });

  it('counts a character outside the basic range once when it is deleted', async () => {
    const terminal = fakeTerminal();
    const prompter = createTerminalPrompter(terminal.input, terminal.output);

    const pending = prompter.askSecret('Password: ');
    terminal.type('ab😀\u007fc\r');

    await expect(pending).resolves.toBe('abc');
  });

  it('ignores arrow keys and other control keys instead of adding them to the secret', async () => {
    const terminal = fakeTerminal();
    const prompter = createTerminalPrompter(terminal.input, terminal.output);

    const pending = prompter.askSecret('Password: ');
    terminal.type('ab\u001b[A\u001b[1;5Dcd\u0001\u0009\r');

    await expect(pending).resolves.toBe('abcd');
  });

  it('resolves with an empty answer for an empty line, and leaves it to the rules to refuse it', async () => {
    const terminal = fakeTerminal();
    const prompter = createTerminalPrompter(terminal.input, terminal.output);

    const pending = prompter.askSecret('Password: ');
    terminal.type('\r');

    await expect(pending).resolves.toBe('');
  });
});

describe('terminal prompter: visible questions', () => {
  it('shows what is typed, including deletions', async () => {
    const terminal = fakeTerminal();
    const prompter = createTerminalPrompter(terminal.input, terminal.output);

    const pending = prompter.ask('Name: ');
    terminal.type('Jx\u007fane\r');

    await expect(pending).resolves.toBe('Jane');
    expect(terminal.shown()).toBe('Name: Jx\b \bane\n');
  });
});

describe('terminal prompter: giving up', () => {
  it.each([
    ['Ctrl+C', '\u0003'],
    ['Ctrl+D on an empty line', '\u0004'],
  ])('is cancelled by %s, and the terminal is restored', async (_name, key) => {
    const terminal = fakeTerminal();
    const prompter = createTerminalPrompter(terminal.input, terminal.output);

    const pending = prompter.askSecret('Password: ');
    terminal.type(key);

    await expect(pending).rejects.toBeInstanceOf(PromptCancelledError);
    expect(terminal.modes).toEqual([true, false]);
    expect(terminal.input.listenerCount('data')).toBe(0);
  });

  it('does not take Ctrl+D as a cancel when something is already typed', async () => {
    const terminal = fakeTerminal();
    const prompter = createTerminalPrompter(terminal.input, terminal.output);

    const pending = prompter.askSecret('Password: ');
    terminal.type('abc\u0004d\r');

    await expect(pending).resolves.toBe('abcd');
  });

  it('is cancelled when the input ends', async () => {
    const terminal = fakeTerminal();
    const prompter = createTerminalPrompter(terminal.input, terminal.output);

    const pending = prompter.askSecret('Password: ');
    terminal.input.emit('end');

    await expect(pending).rejects.toBeInstanceOf(PromptCancelledError);
    expect(terminal.modes).toEqual([true, false]);
  });
});

describe('terminal prompter: input that is not a terminal', () => {
  it('is not interactive when the input is not a terminal, and reads nothing from it', async () => {
    const terminal = fakeTerminal({ isTTY: false });
    const prompter = createTerminalPrompter(terminal.input, terminal.output);

    expect(prompter.isInteractive).toBe(false);
    await expect(prompter.askSecret('Password: ')).rejects.toBeInstanceOf(PromptCancelledError);
    expect(terminal.input.listenerCount('data')).toBe(0);
    expect(terminal.shown()).toBe('');
  });

  it('is not interactive when raw mode is unavailable, because echo could not be turned off', () => {
    const terminal = fakeTerminal({ withRawMode: false });

    expect(createTerminalPrompter(terminal.input, terminal.output).isInteractive).toBe(false);
  });
});
