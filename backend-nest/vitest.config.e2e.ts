import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Testler 2FA'yı açık görür, .env'de kapalı olsa bile.
    env: { TOTP_ENFORCE: 'true' },
  },
});
