/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Worker } from "node:worker_threads";

/** Time allowed for one pattern; an ordinary one takes milliseconds for the longest log. */
export const GREP_TIMEOUT_MS = 5000;

// A string and not a file, as the extension bundles the library into one file.
const WORKER_SOURCE = `
const { parentPort, workerData } = require("node:worker_threads");
const regex = new RegExp(workerData.pattern);
parentPort.postMessage(workerData.lines.filter((line) => regex.test(line)));
`;

/**
 * The lines that match a regular expression. A pattern with nested quantifiers
 * can take hours for one line, and nothing can stop it in the thread it runs
 * in, which would be the main process of Freelens. So it runs in a worker, and
 * is given up after `timeoutMs`.
 */
export function grepLines(lines: string[], pattern: string, timeoutMs = GREP_TIMEOUT_MS): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER_SOURCE, { eval: true, execArgv: [], workerData: { lines, pattern } });
    const finish = (settle: () => void): void => {
      clearTimeout(timer);
      settle();
      void worker.terminate();
    };
    const timer = setTimeout(() => {
      const message = `The grep pattern took longer than ${timeoutMs / 1000} seconds. Use a simpler one, without nested quantifiers.`;
      finish(() => reject(new Error(message)));
    }, timeoutMs);
    worker.once("message", (matching: string[]) => finish(() => resolve(matching)));
    worker.once("error", (error) => finish(() => reject(error)));
    worker.once("exit", () => finish(() => reject(new Error("The search in the log ended without a result."))));
  });
}
