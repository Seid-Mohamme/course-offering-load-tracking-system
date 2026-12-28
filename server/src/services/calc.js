// All load, overload and payment arithmetic. No database access, so it is easy to test.
export const RANKS = {
  ta: 'Level III-V TA', senior_ta: 'Senior TA', chief_1: 'Chief-I', chief_2: 'Chief-II', ga_1: 'GA-I', ga_2: 'GA-II',
  asst_lecturer: 'Assistant Lecturer', lecturer: 'Lecturer', asst_professor: 'Assistant Professor',
  assoc_professor: 'Associate Professor', professor: 'Professor',
};
export const RANK_ORDER = Object.keys(RANKS);
const byRank = (v) => Object.fromEntries(RANK_ORDER.map((r, i) => [r, v[i]]));

// Government budget rates (Birr). null = "–" in the rate table.
const OVERLOAD = [null, null, null, null, 100, 100, 100, 165, 200, 250, 250];
const SUMMER = [100, 150, 200, 200, 110, 110, 110, 175, 210, 250, 250];

export const DEFAULT_SETTINGS = {
  labFactor: 0.67,
  tutFactor: 0.67,
  weeks: { regular: 16, extension: 16, summer: 16 },
  normalLoadByRank: byRank(Array(11).fill(12)),
  positionLoad: { none: 0, dept_head: 6, coordinator: 6, school_dean: 7 },
  // The rate table has no extension column, so extension starts from the overload column.
  rates: { regular: byRank(OVERLOAD), extension: byRank(OVERLOAD), summer: byRank(SUMMER) },
  additionalHoursBasis: 'load', // 'load' = same formula as regular, 'credit' = course credit hours
  lookbackTerms: 2, // the 2 previous terms plus the current term make the 3 consecutive terms
  rankingBasis: 'additional', // 'additional' = extension + summer, 'all' = regular too
};

export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const n = (v) => Number(v ?? 0);

export const courseLoad = (c, s) =>
  n(c.lec_hr) * n(c.lec_sec) + n(c.lab_hr) * s.labFactor * n(c.lab_sec) + n(c.tut_hr) * s.tutFactor * n(c.tut_sec);

const onLeave = (status) => status === 'study_leave' || status === 'maternity_leave';

export function regularLoad(staff, courses, adj, settings) {
  const teaching = courses.reduce((t, c) => t + courseLoad(c, settings), 0);
  const position = adj?.position_load != null ? n(adj.position_load) : n(settings.positionLoad[staff.position]);
  const parts = { hdp: n(adj?.hdp), position, project: n(adj?.project), batch: n(adj?.batch), qa: n(adj?.qa), other: n(adj?.other) };
  const computedTotal = round2(Object.values(parts).reduce((a, b) => a + b, teaching));
  const total = adj?.override_total != null ? n(adj.override_total) : computedTotal;
  const normal = adj?.normal_load != null ? n(adj.normal_load) : n(settings.normalLoadByRank[staff.rank] ?? 12);
  // "Requested" and on-leave staff carry no overload, as in the department's sheet.
  const overload = staff.status === 'active' ? round2(Math.max(0, total - normal)) : 0;
  const agreementHours = adj?.override_agreement_hours != null ? n(adj.override_agreement_hours) : overload;
  return { teaching: round2(teaching), ...parts, computedTotal, total, normal, overload, agreementHours,
    courseCount: courses.length, note: adj?.note ?? '' };
}

export function additionalHours(courses, settings) {
  return round2(courses.reduce((t, c) => t + (settings.additionalHoursBasis === 'credit' ? n(c.cr_hr) : courseLoad(c, settings)), 0));
}

export function payment(hours, rank, program, settings) {
  const rate = settings.rates[program]?.[rank] ?? null;
  const weeks = n(settings.weeks[program]);
  return { rate, weeks, amount: rate == null ? null : round2(n(hours) * weeks * n(rate)) };
}

export const eligible = (staff, program, settings) =>
  !onLeave(staff.status) && staff.status !== 'inactive' && (!staff.rank || settings.rates[program]?.[staff.rank] != null);
