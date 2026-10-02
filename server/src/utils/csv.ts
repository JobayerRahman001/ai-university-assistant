/**
 * Quote-aware CSV parser (hand-rolled, zero dependencies).
 * Handles: quoted fields, escaped quotes (""), commas inside quotes, CRLF/CR/LF,
 * empty lines, and a trailing header row. Never uses regex splitting.
 */

export interface CsvRow {
  rowNumber: number; // 1-based, counting data rows (header = row 0)
  raw: string[];
  data: Record<string, string>;
}

export interface CsvParseResult {
  headers: string[];
  rows: CsvRow[];
  fatalError: string | null;
}

export function parseCsv(input: string): CsvParseResult {
  const text = input.replace(/^\uFEFF/, ''); // strip BOM
  const records: string[][] = [];
  let field = '';
  let record: string[] = [];
  let inQuotes = false;
  let sawAnyChar = false;

  const pushField = () => {
    record.push(field);
    field = '';
  };
  const pushRecord = () => {
    pushField();
    // Skip completely empty records (blank lines).
    if (record.some((f) => f.trim().length > 0)) records.push(record);
    record = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    sawAnyChar = true;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      pushField();
    } else if (ch === '\n') {
      pushRecord();
    } else if (ch === '\r') {
      // Treat \r\n and lone \r as row separators.
      if (text[i + 1] === '\n') i++;
      pushRecord();
    } else {
      field += ch;
    }
  }
  if (inQuotes) {
    return { headers: [], rows: [], fatalError: 'Malformed CSV: an opened quote was never closed' };
  }
  if (sawAnyChar && (field.length > 0 || record.length > 0)) pushRecord();

  if (records.length === 0) {
    return { headers: [], rows: [], fatalError: 'CSV is empty' };
  }
  const headers = records[0].map((h) => h.trim().toLowerCase().replace(/^\uFEFF/, ''));
  const rows: CsvRow[] = [];
  for (let i = 1; i < records.length; i++) {
    const raw = records[i];
    const data: Record<string, string> = {};
    headers.forEach((h, idx) => {
      data[h] = (raw[idx] ?? '').trim();
    });
    rows.push({ rowNumber: i, raw, data });
  }
  return { headers, rows, fatalError: null };
}
