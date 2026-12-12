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

  it("formats durations of an hour or more as HH:MM:SS", () => {
    expect(formatTimer(3_600)).toBe("01:00:00");
    expect(formatTimer(3_699)).toBe("01:01:39");
    expect(formatTimer(7_500)).toBe("02:05:00");
    expect(formatTimer(360_000)).toBe("100:00:00");
  });

  it("clamps negative and non-finite values to 00:00 and rounds ms countdowns up", () => {
    expect(formatTimer(-5)).toBe("00:00");
    expect(formatTimer(Number.NaN)).toBe("00:00");
    expect(formatTimer(Number.POSITIVE_INFINITY)).toBe("00:00");
    expect(formatTimerMs(1)).toBe("00:01");
    expect(formatTimerMs(3_600_000)).toBe("01:00:00");
    expect(formatTimerMs(3_600_001)).toBe("01:00:01");
  });
});
