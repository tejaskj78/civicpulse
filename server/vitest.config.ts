import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: ["./tests/global-setup.ts"],
    fileParallelism: false,
    testTimeout: 20_000,
    env: {
      NODE_ENV: "test",
      JWT_SECRET: "test-secret",
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgresql://postgres@localhost:5432/civicpulse_test",
      // Small limit so the aggregation path is exercised with a small fixture.
      MAP_POINT_LIMIT_HIGH_ZOOM: "50",
      MAP_RATE_LIMIT_PER_MINUTE: "100000",
      CREATE_RATE_LIMIT_PER_MINUTE: "100000",
    },
  },
});
