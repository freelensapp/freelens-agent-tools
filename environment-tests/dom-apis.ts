/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// DOM APIs, which the library must not reach, because it runs in the main
// process. Compiled together with the sources, where every marked line has to
// fail: `@ts-expect-error` inverts the check, so a dependency whose declaration
// brings the DOM in fails `type:check` with an unused directive instead.

// @ts-expect-error the DOM, which the main process does not have
export const title = document.title;

// @ts-expect-error the DOM, which the main process does not have
export const origin = window.location.origin;
