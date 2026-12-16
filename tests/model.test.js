import test from "node:test";
import assert from "node:assert/strict";
import { getMonthSummary, getStudentMonthSummary } from "../model.js";

const state = {
  groups: [
    { id: "monthly", feeType: "monthly", amount: 500 },
    { id: "lesson", feeType: "perLesson", amount: 80 },
  ],
  students: [
    { id: "s1", groupId: "monthly" },
    { id: "s2", groupId: "lesson" },
  ],
  attendance: [
    { studentId: "s2", date: "2026-12-01", present: true },
    { studentId: "s2", date: "2026-12-01", present: true },
    { studentId: "s2", date: "2026-12-03", present: true },
    { studentId: "s2", date: "2026-11-29", present: true },
  ],
  payments: [
    { studentId: "s1", amount: 200, date: "2026-12-05" },
    { studentId: "s2", amount: 50, date: "2026-12-06" },
    { studentId: "s1", amount: 100, date: "2026-11-30" },
  ],
};

test("monthly fees subtract only payments made during the selected month", () => {
  assert.deepEqual(getStudentMonthSummary(state, "s1", "2026-12"), {
    expected: 500,
    paid: 200,
    due: 300,
    lessons: 0,
  });
});

test("per-lesson fees count unique attended dates in the selected month", () => {
  assert.deepEqual(getStudentMonthSummary(state, "s2", "2026-12"), {
    expected: 160,
    paid: 50,
    due: 110,
    lessons: 2,
  });
});

test("month totals aggregate fees, payments, and remaining balances", () => {
  assert.deepEqual(getMonthSummary(state, "2026-12"), {
    expected: 660,
    paid: 250,
    due: 410,
  });
});

test("payments above the expected fee do not produce a negative balance", () => {
  const overpaid = {
    ...state,
    payments: [{ studentId: "s1", amount: 600, date: "2026-12-05" }],
  };
  assert.equal(getStudentMonthSummary(overpaid, "s1", "2026-12").due, 0);
});
