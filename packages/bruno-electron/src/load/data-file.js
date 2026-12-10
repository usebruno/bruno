/**
 * Iteration data for load tests: a CSV or JSON file whose rows give virtual
 * users different values (logins, IDs, payloads). Each column becomes a
 * variable, so requests use {{column}} and scripts use bru.getVar('column').
 *
 * Assignment modes:
 * - 'user':       each virtual user keeps one row (user N gets row N, wrapping round)
 * - 'sequential': every run takes the next row, shared across users (round-robin)
 * - 'random':     every run takes a random row
 */
const fs = require('node:fs/promises');
const path = require('node:path');

const MAX_BYTES = 20 * 1024 * 1024;
const MAX_ROWS = 200000;
const DATA_MODES = new Set(['user', 'sequential', 'random']);

// RFC 4180 CSV: quoted fields, "" escapes, commas and newlines inside quotes, CRLF or LF.
const parseCsv = (text) => {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"' && field === '') {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (quoted) throw new Error('The CSV file has an unclosed quote.');
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }

  const nonEmpty = rows.filter((cells) => cells.some((cell) => cell !== ''));
  if (!nonEmpty.length) throw new Error('The CSV file is empty.');
  const columns = nonEmpty[0].map((name) => name.trim());
  if (columns.some((name) => !name)) throw new Error('Every column in the first row of the CSV needs a name.');
  return {
    columns,
    rows: nonEmpty.slice(1).map((cells, line) => {
      if (cells.length !== columns.length) {
        throw new Error(`Row ${line + 2} of the CSV has ${cells.length} values, but the header has ${columns.length} columns.`);
      }
      return Object.fromEntries(columns.map((name, index) => [name, cells[index]]));
    })
  };
};

const parseJson = (text) => {
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error(`The JSON file isn't valid JSON: ${error.message}`);
  }
  if (!Array.isArray(data) || !data.length || !data.every((row) => row && typeof row === 'object' && !Array.isArray(row))) {
    throw new Error('The JSON file must be an array of objects, e.g. [{"email": "a@example.com"}].');
  }
  const columns = [...new Set(data.flatMap((row) => Object.keys(row)))];
  // Variables are strings; nested values are kept as JSON text.
  const rows = data.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [
    key,
    value !== null && typeof value === 'object' ? JSON.stringify(value) : value
  ])));
  return { columns, rows };
};

const parseDataText = (text, extension) => {
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const parsed = extension === '.json' ? parseJson(clean) : parseCsv(clean);
  if (!parsed.rows.length) throw new Error('The file has a header but no data rows.');
  if (parsed.rows.length > MAX_ROWS) throw new Error(`The file has ${parsed.rows.length.toLocaleString()} rows; the limit is ${MAX_ROWS.toLocaleString()}.`);
  return parsed;
};

const readDataFile = async (filePath) => {
  const extension = path.extname(filePath).toLowerCase();
  if (extension !== '.csv' && extension !== '.json') throw new Error('Choose a .csv or .json file.');
  const stats = await fs.stat(filePath);
  if (stats.size > MAX_BYTES) throw new Error(`The file is ${(stats.size / 1048576).toFixed(1)} MB; the limit is ${MAX_BYTES / 1048576} MB.`);
  return parseDataText(await fs.readFile(filePath, 'utf8'), extension);
};

// Picks rows for one worker. Sequential runs interleave across workers so every
// worker takes different rows without coordinating: worker w uses w, w+W, w+2W…
const createRowPicker = ({ data, workerIndex = 0, workerCount = 1 }) => {
  if (!data?.rows?.length) return null;
  const { rows } = data;
  const mode = DATA_MODES.has(data.mode) ? data.mode : 'user';
  let next = workerIndex;
  return {
    mode,
    forUser: (virtualUserNumber) => rows[(virtualUserNumber - 1) % rows.length],
    forRun: () => {
      if (mode === 'random') return rows[Math.floor(Math.random() * rows.length)];
      const row = rows[next % rows.length];
      next += workerCount;
      return row;
    }
  };
};

module.exports = { parseCsv, parseDataText, readDataFile, createRowPicker, DATA_MODES };
