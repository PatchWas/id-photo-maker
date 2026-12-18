// Groups for the home screen tabs and the "All sizes" screen, in display order.
import { t } from '../i18n';
import { PRESETS, type Preset } from './presets';

export type AllFilter = 'popular' | 'work' | 'travel' | 'sizes' | 'all';

const byId = (id: string) => PRESETS.find((p) => p.id === id);
const pick = (ids: string[]) => ids.map(byId).filter((p): p is Preset => !!p);

const POPULAR = [
  'th-1in', 'th-1in-25x35', 'th-passport-size', 'th-student-card', 'th-a-level', 'th-exam-application',
  'th-civil-service-digital', 'th-civil-service-paper', 'th-2in-4x6', 'th-resume', 'th-2in', 'th-1_5in',
];
const WORK = [
  'th-resume', 'th-tgat-tpat', 'th-exam-application', 'th-civil-service-digital', 'th-civil-service-paper', 'th-a-level',
  'th-tpat1', 'th-university-card', 'th-student-card', 'th-flight-attendant', 'th-nurse', 'th-medical-cert',
  'th-level-test', 'th-topik', 'th-hsk', 'th-jlpt', 'th-dorm-id', 'th-lawyer', 'th-engineer-license', 'th-taxi-license',
  'th-real-estate-agent', 'th-tour-guide', 'th-insurance-agent', 'th-psychologist', 'th-social-worker',
  'th-clinical-psychologist', 'th-occupational-therapist', 'th-physical-therapist', 'th-teacher-license',
  'th-nutritionist', 'th-pharmacist', 'th-health-check',
];
const TRAVEL = [
  'th-passport-size', 'us-visa', 'cn-visa', 'kr-working-holiday', 'au-working-holiday', 'th-visa', 'schengen-visa',
  'uk-youth-mobility', 'jp-visa-30x40', 'jp-working-holiday', 'nz-visa', 'jp-residence-card', 'ae-evisa', 'de-visa',
  'ca-visa', 'jp-visa', 'us-passport', 'uk-passport-print', 'uk-passport-digital',
];
const SIZES = ['th-2in-4x6', 'th-1in-25x35', 'th-1in', 'th-1in-kmitl', 'th-1in-25x30', 'th-1_5in', 'th-2in', 'generic-35x45'];

export const CATEGORIES: { id: AllFilter; label: () => string; list: () => Preset[] }[] = [
  { id: 'popular', label: () => t.catPopular, list: () => pick(POPULAR) },
  { id: 'work', label: () => t.catWorkStudy, list: () => pick(WORK) },
  { id: 'travel', label: () => t.catTravel, list: () => pick(TRAVEL) },
  { id: 'sizes', label: () => t.catSizes, list: () => pick(SIZES) },
  { id: 'all', label: () => t.allSpecs, list: () => PRESETS },
];
