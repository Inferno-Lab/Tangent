import { configureLanguages } from '@tangent/web-ui/i18n';
import en from './i18n/en.json';

// The console is read by Tangent's own people, in English only (AGENTS.md; rules.test.ts fails on another catalogue or a
// language picker). English is set before any page loads, so labels kept in constants are English too.
configureLanguages({ en, surface: 'console', api: (import.meta.env.VITE_API_URL as string | undefined) ?? '', englishOnly: true });
void import('./boot');
