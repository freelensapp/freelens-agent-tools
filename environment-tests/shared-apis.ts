/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// Globals that Node shares with the browser. All of it has to pass.

export const id = globalThis.crypto.randomUUID();
export const bytes = new TextEncoder().encode("fixture");
export const text = new TextDecoder().decode(bytes);
export const url = new URL("https://fixture.invalid/path?query=1");
export const query = new URLSearchParams(url.search).get("query");
export const controller = new AbortController();
export const clone = structuredClone({ nested: [1, 2, 3] });

const timer = setTimeout(() => controller.abort(), 0);

clearTimeout(timer);
queueMicrotask(() => undefined);
