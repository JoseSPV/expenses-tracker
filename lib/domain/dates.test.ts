import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fillMonthGaps, nextDueDate } from "./dates.ts";

/** Follows a bill through `count` payments, as logging each one does. */
function schedule(start: string, frequency: "monthly" | "yearly", count: number, dueDay?: number): string[] {
  const dates = [start];
  for (let i = 1; i < count; i++) dates.push(nextDueDate(dates[i - 1], frequency, dueDay));
  return dates;
}

describe("nextDueDate", () => {
  it("moves weekly items seven days", () => {
    assert.equal(nextDueDate("2026-12-29", "weekly"), "2027-01-05");
  });

  it("keeps a monthly bill on the 31st after a short month", () => {
    assert.deepEqual(schedule("2027-01-31", "monthly", 5, 31), ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31"]);
  });

  it("keeps a monthly bill on the 30th after February", () => {
    assert.deepEqual(schedule("2028-01-30", "monthly", 3, 30), ["2028-01-30", "2028-02-29", "2028-03-30"]);
  });

  it("keeps a yearly bill on Feb 29 for leap years", () => {
    assert.deepEqual(schedule("2028-02-29", "yearly", 5, 29), ["2028-02-29", "2029-02-28", "2030-02-28", "2031-02-28", "2032-02-29"]);
  });

  it("uses the day of the date when no due day is stored", () => {
    assert.equal(nextDueDate("2027-01-15", "monthly"), "2027-02-15");
    assert.equal(nextDueDate("2027-01-31", "monthly"), "2027-02-28");
  });

  it("ignores a due day that is not a day of the month", () => {
    assert.equal(nextDueDate("2027-01-15", "monthly", 0), "2027-02-15");
    assert.equal(nextDueDate("2027-01-15", "monthly", 40), "2027-02-15");
    assert.equal(nextDueDate("2027-01-15", "monthly", Number.NaN), "2027-02-15");
  });
});

describe("fillMonthGaps", () => {
  const snap = (month: string, assets: number, liabilities = 0) => ({ month, assets, liabilities });

  it("repeats the last totals for months without a snapshot", () => {
    assert.deepEqual(fillMonthGaps([snap("2026-12", 50), snap("2026-09", 10, 2)], "2026-12"), [
      snap("2026-09", 10, 2),
      snap("2026-10", 10, 2),
      snap("2026-11", 10, 2),
      snap("2026-12", 50),
    ]);
  });

  it("fills through the end month across a year change", () => {
    assert.deepEqual(
      fillMonthGaps([snap("2026-11", 10)], "2027-01").map((s) => s.month),
      ["2026-11", "2026-12", "2027-01"],
    );
  });

  it("leaves complete and empty histories alone", () => {
    const history = [snap("2026-11", 10), snap("2026-12", 20)];
    assert.deepEqual(fillMonthGaps(history, "2026-12"), history);
    assert.deepEqual(fillMonthGaps([], "2026-12"), []);
  });
});
