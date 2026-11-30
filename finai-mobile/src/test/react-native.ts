// Stand-in for 'react-native' in unit tests (see vitest.config.ts). Tests change Platform.OS as needed.
export const Platform = {
  OS: 'ios' as 'ios' | 'android' | 'web',
  select<T>(options: { ios?: T; android?: T; web?: T; default?: T }): T | undefined {
    return options[Platform.OS] ?? options.default;
  },
};

export const AppState = {
  addEventListener: () => ({ remove: () => {} }),
};
