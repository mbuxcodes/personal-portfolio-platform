import { runOperationsTool } from './operations-tool.js';
import { createTerminalPrompter } from './terminal-prompts.js';

// The entry of the operations tool (M4.4, TD-034). Like `index.ts`, it is a file with side effects
// at import time. It reads the command line, runs one command, and leaves with its exit code. It
// starts no server and opens no port.

const exitCode = await runOperationsTool({
  argv: process.argv.slice(2),
  prompter: createTerminalPrompter(process.stdin, process.stdout),
  out: (text) => {
    process.stdout.write(text);
  },
  err: (text) => {
    process.stderr.write(text);
  },
});

// Leave only after everything written so far has reached the terminal or the log.
process.exitCode = exitCode;
process.stderr.write('', () => process.stdout.write('', () => process.exit(exitCode)));
