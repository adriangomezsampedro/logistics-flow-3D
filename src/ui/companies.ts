import { validateConfig, type ValidationResult } from '../config/validate.ts';

/** Shown first. If the file does not exist, the first one in the folder is used. */
const DEFAULT_COMPANY = 'urban-delivery';

export interface CompanyEntry {
  id: string;
  label: string;
  result: ValidationResult;
}

/** Every JSON file in configs/ is found when the site is built. */
const files = import.meta.glob<unknown>('../../configs/*.json', { eager: true, import: 'default' });

export const companies: CompanyEntry[] = Object.entries(files)
  .map(([path, raw]) => {
    const id = path.split('/').at(-1)!.replace(/\.json$/, '');
    const result = validateConfig(raw, id);
    return { id, label: result.ok ? result.config.company.name : `${id} (errors)`, result };
  })
  .sort((a, b) => Number(b.id === DEFAULT_COMPANY) - Number(a.id === DEFAULT_COMPANY));
