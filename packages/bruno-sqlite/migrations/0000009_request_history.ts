export const up = (): string => `
  CREATE TABLE request_history (
    id TEXT PRIMARY KEY NOT NULL,
    window_id INTEGER NOT NULL,
    payload_file_id INTEGER NOT NULL REFERENCES files(id),
    body_file_id INTEGER REFERENCES files(id)
  );
`;

export const down = (): string => 'DROP TABLE request_history;';
