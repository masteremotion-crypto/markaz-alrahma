export function getStudentMonthSummary(state, studentId, month) {
  const student = state.students.find((item) => item.id === studentId);
  if (!student) return { expected: 0, paid: 0, due: 0, lessons: 0 };

  const group = state.groups.find((item) => item.id === student.groupId);
  const attendedDates = new Set(
    state.attendance
      .filter((item) => item.studentId === studentId && item.date.startsWith(month) && item.present)
      .map((item) => item.date),
  );
  const lessons = attendedDates.size;
  const expected = !group
    ? 0
    : group.feeType === "perLesson"
      ? lessons * group.amount
      : group.amount;
  const paid = state.payments
    .filter((item) => item.studentId === studentId && item.date.startsWith(month))
    .reduce((sum, item) => sum + item.amount, 0);

  return { expected, paid, due: Math.max(expected - paid, 0), lessons };
}

export function getMonthSummary(state, month) {
  return state.students.reduce(
    (summary, student) => {
      const studentSummary = getStudentMonthSummary(state, student.id, month);
      summary.expected += studentSummary.expected;
      summary.paid += studentSummary.paid;
      summary.due += studentSummary.due;
      return summary;
    },
    { expected: 0, paid: 0, due: 0 },
  );
}
