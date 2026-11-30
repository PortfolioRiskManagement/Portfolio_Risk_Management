// Purpose: Run the mobile app's logic tests in Node. React Native itself only runs on a device,
// so imports of 'react-native' resolve to a small stand-in with just what the logic files use.
import path from 'path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      'react-native': path.resolve(__dirname, 'src/test/react-native.ts'),
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
