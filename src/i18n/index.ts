import en from './en';
import ru from './ru';
import es from './es';
import zh from './zh';
import hi from './hi';
import ar from './ar';

const messages = { en, ru, es, zh, hi, ar };
type Locale = keyof typeof messages;
type Message = keyof typeof en;
type Values = Record<string, string | number>;
type Translate = (key: Message, values?: Values) => string;

const supportedLocale = (value: string): Locale | undefined => {
  const language = value.trim().toLowerCase().split(/[-_.@]/, 1)[0];
  return language && Object.hasOwn(messages, language) ? language as Locale : undefined;
};

export const resolveLocale = (value: unknown): Locale =>
  (typeof value === 'string' ? supportedLocale(value) : undefined) ?? 'en';

export const detectLocale = (): Locale => resolveLocale(
  process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG ||
  Intl.DateTimeFormat().resolvedOptions().locale,
);

// Each CLI invocation uses one project locale, including concurrent API checks.
let locale: Locale = 'en';
export const getLocale = (): Locale => locale;
export const setLocale = (value: Locale): void => { locale = value; };

const format = (template: string, values: Values = {}): string =>
  template.replace(/\{(\w+)\}/g, (placeholder, key: string) => values[key]?.toString() ?? placeholder);

export const t: Translate = (key, values) => format(messages[locale][key], values);
export const english: Translate = (key, values) => format(en[key], values);
