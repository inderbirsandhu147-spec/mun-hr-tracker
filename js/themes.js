export const COLOR_MODES = ['light', 'dark', 'system'];

export const themes = {
  diplomatic: {
    name: 'UN Diplomatic Blue',
    description: 'Official United Nations azure with Laurel Gold accents',
    primary: '#1D5B9B',
    dark: '#123C69',
    soft: '#E8F1FA',
    accent: '#C89B3C',
    background: '#F4F7FB',
    darkMode: {
      primary: '#4D96E6',
      dark: '#7CB5F5',
      soft: 'rgba(77, 150, 230, 0.16)',
      accent: '#E2B454',
      background: '#0B111E'
    }
  },
  secretariat: {
    name: 'Secretariat Navy',
    description: 'Executive midnight navy with ceremonial gold trim',
    primary: '#1E3A63',
    dark: '#102442',
    soft: '#E6ECF5',
    accent: '#D4A53B',
    background: '#F3F6FA',
    darkMode: {
      primary: '#638FD1',
      dark: '#93B4E8',
      soft: 'rgba(99, 143, 209, 0.17)',
      accent: '#E5B94E',
      background: '#0A0F1A'
    }
  },
  geneva: {
    name: 'Geneva Emerald',
    description: 'Calm assembly-hall emerald paired with crisp gold',
    primary: '#1F6E5A',
    dark: '#144B3D',
    soft: '#E4F3EE',
    accent: '#C89B3C',
    background: '#F3F9F7',
    darkMode: {
      primary: '#3FB997',
      dark: '#6ED4B7',
      soft: 'rgba(63, 185, 151, 0.16)',
      accent: '#E2B454',
      background: '#0A1312'
    }
  },
  security: {
    name: 'Security Council Slate',
    description: 'Precision steel slate with diplomatic gold highlights',
    primary: '#35526E',
    dark: '#213549',
    soft: '#E9EEF4',
    accent: '#C89B3C',
    background: '#F5F7FA',
    darkMode: {
      primary: '#6C94BA',
      dark: '#98B8D6',
      soft: 'rgba(108, 148, 186, 0.17)',
      accent: '#E2B454',
      background: '#0C1117'
    }
  },
  ecosoc: {
    name: 'ECOSOC Burgundy',
    description: 'Formal chamber crimson balanced by neutral slate',
    primary: '#8E2F47',
    dark: '#641D30',
    soft: '#F8E9ED',
    accent: '#C89B3C',
    background: '#FAF6F7',
    darkMode: {
      primary: '#E06382',
      dark: '#F08DA5',
      soft: 'rgba(224, 99, 130, 0.17)',
      accent: '#E2B454',
      background: '#130D11'
    }
  },
  laurel: {
    name: 'Laurel Gold & Ink',
    description: 'Ceremonial bronze-gold with deep diplomatic sapphire',
    primary: '#986B19',
    dark: '#6C4A0D',
    soft: '#FAF1DF',
    accent: '#1D5B9B',
    background: '#FBF9F4',
    darkMode: {
      primary: '#E0AF48',
      dark: '#F0CA75',
      soft: 'rgba(224, 175, 72, 0.16)',
      accent: '#5CA2ED',
      background: '#12100C'
    }
  }
};

export const themeKey = user => `apu-mun-theme:${user?.uid || user?.memberId || 'global'}`;
export const colorModeKey = user => `apu-mun-mode:${user?.uid || user?.memberId || 'global'}`;

export function readTheme(user, storage = globalThis.localStorage) {
  try {
    const value = storage?.getItem(themeKey(user)) || storage?.getItem('apu-mun-theme:global');
    return themes[value] ? value : 'diplomatic';
  } catch {
    return 'diplomatic';
  }
}

export function readColorMode(user, storage = globalThis.localStorage) {
  try {
    const value = storage?.getItem(colorModeKey(user)) || storage?.getItem('apu-mun-mode:global');
    return COLOR_MODES.includes(value) ? value : 'light';
  } catch {
    return 'light';
  }
}

export function resolvedColorMode(modePreference = 'light') {
  if (modePreference === 'dark') return 'dark';
  if (modePreference === 'light') return 'light';
  try {
    return globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyTheme(user, themeValue = readTheme(user), modePreference = readColorMode(user)) {
  const name = themes[themeValue] ? themeValue : 'diplomatic';
  const pref = COLOR_MODES.includes(modePreference) ? modePreference : 'light';
  const effectiveMode = resolvedColorMode(pref);
  const t = themes[name];
  const palette = effectiveMode === 'dark' ? t.darkMode : t;

  if (typeof document !== 'undefined' && document.documentElement) {
    const root = document.documentElement;
    root.dataset.theme = name;
    root.dataset.colorMode = effectiveMode;
    root.dataset.colorPref = pref;
    root.style.colorScheme = effectiveMode;
    for (const [key, v] of Object.entries({
      '--primary': palette.primary,
      '--primary-dark': palette.dark,
      '--soft': palette.soft,
      '--accent': palette.accent,
      '--bg': palette.background
    })) {
      root.style.setProperty(key, v);
    }
  }
  return { theme: name, mode: effectiveMode, preference: pref };
}

export function saveTheme(user, value, storage = globalThis.localStorage) {
  if (!themes[value]) throw new Error('Choose one of the available MUN themes.');
  try {
    storage?.setItem(themeKey(user), value);
    storage?.setItem('apu-mun-theme:global', value);
  } catch {}
  return applyTheme(user, value, readColorMode(user, storage));
}

export function saveColorMode(user, modePreference, storage = globalThis.localStorage) {
  if (!COLOR_MODES.includes(modePreference)) throw new Error('Choose Light, Dark, or System mode.');
  try {
    storage?.setItem(colorModeKey(user), modePreference);
    storage?.setItem('apu-mun-mode:global', modePreference);
  } catch {}
  return applyTheme(user, readTheme(user, storage), modePreference);
}

export function toggleColorMode(user, storage = globalThis.localStorage) {
  const current = resolvedColorMode(readColorMode(user, storage));
  const next = current === 'dark' ? 'light' : 'dark';
  return saveColorMode(user, next, storage);
}
