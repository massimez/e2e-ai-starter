// Never inherit application database or Redis credentials in tests.
// Integration suites opt in with their own *_TEST_DATABASE_URL variables.
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:1/test";
process.env.REDIS_URL = "redis://127.0.0.1:1";
