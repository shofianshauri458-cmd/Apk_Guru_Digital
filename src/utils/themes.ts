import type { AppThemeId } from '../types';

export interface AppThemeOption {
  id: AppThemeId;
  name: string;
  tagline: string;
  previewFrom: string;
  previewTo: string;
  swatchHex: string;
}

export const DEFAULT_APP_THEME_ID: AppThemeId = 'azure';

export const APP_THEMES: AppThemeOption[] = [
  {
    id: 'azure',
    name: 'Biru Akademik',
    tagline: 'Klasik sekolah modern & bersih',
    previewFrom: '#2563eb',
    previewTo: '#0ea5e9',
    swatchHex: '#2563eb',
  },
  {
    id: 'emerald',
    name: 'Zamrud Pendidikan',
    tagline: 'Segar, tenang & seimbang',
    previewFrom: '#059669',
    previewTo: '#14b8a6',
    swatchHex: '#059669',
  },
  {
    id: 'indigo',
    name: 'Indigo Modern',
    tagline: 'Elegan dengan aksen ungu-biru',
    previewFrom: '#4f46e5',
    previewTo: '#7c3aed',
    swatchHex: '#4f46e5',
  },
  {
    id: 'amber',
    name: 'Emas Nusantara',
    tagline: 'Hangat, berwibawa & cerah',
    previewFrom: '#d97706',
    previewTo: '#ea580c',
    swatchHex: '#d97706',
  },
  {
    id: 'rose',
    name: 'Merah Delima',
    tagline: 'Tegas, bersemangat & kontras',
    previewFrom: '#e11d48',
    previewTo: '#f43f5e',
    swatchHex: '#e11d48',
  },
  {
    id: 'slate',
    name: 'Monokrom Grafit',
    tagline: 'Minimalis fokus data netral',
    previewFrom: '#334155',
    previewTo: '#475569',
    swatchHex: '#334155',
  },
];

export function isValidAppThemeId(value: string | null | undefined): value is AppThemeId {
  return APP_THEMES.some((theme) => theme.id === value);
}

export function resolveAppThemeId(value: string | null | undefined): AppThemeId {
  return isValidAppThemeId(value) ? value : DEFAULT_APP_THEME_ID;
}

export function getAppTheme(themeId: AppThemeId): AppThemeOption {
  return APP_THEMES.find((theme) => theme.id === themeId) ?? APP_THEMES[0];
}
