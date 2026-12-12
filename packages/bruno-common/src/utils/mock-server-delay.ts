const MOCK_SERVER_DELAY_MAX_MS = 20000;

const getMockServerDelayError = (delay: unknown): string => {
  const value = String(delay ?? '').trim();

  if (!value.length) {
    return '';
  }

  if (!/^\d+$/.test(value)) {
    return 'Delay must be a whole number of milliseconds';
  }

  if (Number(value) > MOCK_SERVER_DELAY_MAX_MS) {
    return `Delay must be ${MOCK_SERVER_DELAY_MAX_MS} ms or less`;
  }

  return '';
};

export { MOCK_SERVER_DELAY_MAX_MS, getMockServerDelayError };
