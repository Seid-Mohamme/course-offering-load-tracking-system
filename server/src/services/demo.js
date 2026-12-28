export const DEMO_PASSWORDS = {
  admin: 'admin@1234',
  department_head: 'head@1234', school_dean: 'dean@1234', finance: 'finance@1234', committee: 'committee@1234', registrar: 'registrar@1234', deputy_director: 'deputy@1234', director: 'director@1234', instructor: 'staff@1234',
};
export const demoEmail = (username) => `${username}@ddu.edu.et`;
export const demoMode = () => process.env.DEMO_MODE === 'true';
// Office accounts that exist only in the demo (the head and dean come from the 2019 data).
export const DEMO_OFFICE = [
  ['admin', 'admin', null], ['finance', 'finance', null], ['registrar', 'registrar', null], ['deputy', 'deputy_director', null], ['director', 'director', null], ['committee', 'committee', null], ['head.cs', 'department_head', 'CS'], ['head.se', 'department_head', 'SE'],
];
