/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { grepLines } from "./grep-lines.js";

describe("grepLines", () => {
  it("returns the lines that match, in their order", async () => {
    expect(await grepLines(["b 1", "a 2", "żółw 3", "b 4"], "^b|ż")).toEqual(["b 1", "żółw 3", "b 4"]);
    expect(await grepLines(["a"], "b")).toEqual([]);
  });

  it("gives up a pattern that takes too long, and does not block the thread meanwhile", async () => {
    let ticks = 0;
    const interval = setInterval(() => ticks++, 10);
    try {
      await expect(grepLines([`${"a".repeat(60)}!`], "^(a+)+$", 300)).rejects.toThrow(
        "The grep pattern took longer than 0.3 seconds.",
      );
    } finally {
      clearInterval(interval);
    }
    expect(ticks).toBeGreaterThan(5);
  });

  it("rejects an invalid pattern", async () => {
    await expect(grepLines(["a"], "(")).rejects.toThrow("Invalid regular expression");
  });
});
