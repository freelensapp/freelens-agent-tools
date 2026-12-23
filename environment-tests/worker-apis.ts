/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// Worker globals that Node does not have. Every marked line has to fail, as in
// `dom-apis.ts`.

// @ts-expect-error a worker global, which the main process does not have
export const scope = self;

// @ts-expect-error a worker global, which the main process does not have
export const post = postMessage;
