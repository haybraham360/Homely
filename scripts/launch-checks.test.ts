import { forYou, launchLines, type Project } from './launch-checks';

const ready: Project = {
  allowSamples: false,
  bookingsEnabled: true,
  sampleStays: 0,
  demoPayments: false,
  demoGuests: false,
  publishedStays: 20,
  missingLists: 0,
  holidaysUntil: '2028-01-02',
  operators: 1,
  operatorsWithPhone: 1,
  hosts: 5,
  activeTaxRules: [],
  functionsMissing: [],
};
const bad = (over: Partial<Project>) =>
  launchLines({ ...ready, ...over }, '2026-12-24')
    .filter((l) => !l.ok)
    .map((l) => l.text);

it('a ready project has nothing against it', () => {
  expect(bad({})).toEqual([]);
});

it.each([
  [{ allowSamples: true }, /turned ON/],
  [{ sampleStays: 26 }, /26 sample stays/],
  [{ demoPayments: true }, /Pretend payments/],
  [{ demoGuests: true }, /Anonymous/],
  [{ publishedStays: 0 }, /No stays/],
  [{ missingLists: 3 }, /setup:project/],
  [{ holidaysUntil: '2027-12-23' }, /only until 2027-12-23/],
  [{ holidaysUntil: null }, /never/],
  [{ hosts: 0 }, /host role/],
  [{ operators: 0 }, /operator role/],
  [{ operatorsWithPhone: 0 }, /alerts on a phone/],
  [{ functionsMissing: ['search', 'jobs'] }, /search, jobs/],
  [{ bookingsEnabled: false }, /turned off/],
] as [Partial<Project>, RegExp][])('says what is wrong: %j', (over, words) => {
  const lines = bad(over);
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatch(words);
});

it('always leaves the tax question and the owner’s lines to a person', () => {
  expect(forYou({ activeTaxRules: [] })[0]).toMatch(/No tax rule/);
  expect(forYou({ activeTaxRules: ['Lagos 5%'] })[0]).toMatch(/Lagos 5%/);
  expect(forYou({ activeTaxRules: [] }).at(-1)).toMatch(/only the owner/);
});
