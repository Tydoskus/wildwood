import { describe, expect, it } from "vitest";
import { formatTimer, formatTimerMs } from "./timer-format";

describe("formatTimer", () => {
  it("formats durations under an hour as MM:SS", () => {
    expect(formatTimer(0)).toBe("00:00");
    expect(formatTimer(45)).toBe("00:45");
    expect(formatTimer(60)).toBe("01:00");
    expect(formatTimer(750)).toBe("12:30");
    expect(formatTimer(3_599)).toBe("59:59");
  });

  it("formats durations of an hour or more as rounded hours or days", () => {
    expect(formatTimer(3_600)).toBe("1 h");
    expect(formatTimer(4_800)).toBe("1 h");        // 1 h 20 m
    expect(formatTimer(5_400)).toBe("2 h");        // 1 h 30 m
    expect(formatTimer(23 * 3_600)).toBe("23 h");
    expect(formatTimer(23 * 3_600 + 1_800)).toBe("1 d");
    expect(formatTimer(25 * 3_600)).toBe("1 d");
    expect(formatTimer(310 * 3_600)).toBe("13 d");
  });

  it("clamps negative and non-finite values to 00:00 and rounds ms countdowns up", () => {
    expect(formatTimer(-5)).toBe("00:00");
    expect(formatTimer(Number.NaN)).toBe("00:00");
    expect(formatTimer(Number.POSITIVE_INFINITY)).toBe("00:00");
    expect(formatTimerMs(1)).toBe("00:01");
    expect(formatTimerMs(3_600_000)).toBe("1 h");
    expect(formatTimerMs(3_599_001)).toBe("1 h");
  });
});
