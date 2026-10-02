import fs from 'node:fs/promises';
import pdfParse from 'pdf-parse/lib/pdf-parse.js';
import mammoth from 'mammoth';
import JSZip from 'jszip';

export type DocType = 'pdf' | 'docx' | 'txt' | 'pptx';

export interface ExtractResult {
  text: string;
  docType: DocType;
}

export async function extractText(filePath: string, mimeType: string, originalName: string): Promise<ExtractResult> {
  const ext = originalName.toLowerCase().split('.').pop() ?? '';
  let docType: DocType;
  if (mimeType === 'application/pdf' || ext === 'pdf') docType = 'pdf';
  else if (mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || ext === 'docx') docType = 'docx';
  else if (mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' || ext === 'pptx') docType = 'pptx';
  else if (mimeType === 'text/plain' || ext === 'txt' || ext === 'md') docType = 'txt';
  else throw new Error(`Unsupported file type: ${mimeType || ext || 'unknown'}`);

  const buffer = await fs.readFile(filePath);
  let text: string;
  switch (docType) {
    case 'pdf': {
      const result = await (pdfParse as unknown as (b: Buffer) => Promise<{ text: string }>)(buffer);
      text = result.text;
      break;
    }
    case 'docx': {
      const result = await mammoth.extractRawText({ buffer });
      text = result.value;
      break;
    }
    case 'pptx': {
      text = await extractPptxText(buffer);
      break;
    }
    case 'txt': {
      text = buffer.toString('utf8');
      break;
    }
  }
  return { text, docType };
}

async function extractPptxText(buffer: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => {
      const na = Number(a.match(/(\d+)\.xml$/)?.[1] ?? 0);
      const nb = Number(b.match(/(\d+)\.xml$/)?.[1] ?? 0);
      return na - nb;
    });
  const parts: string[] = [];
  for (const name of slideFiles) {
    const xml = await zip.files[name].async('string');
    // Collect all text runs <a:t>...</a:t> in document order.
    const runs = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) => m[1]);
    const slideText = runs
      .map((t) => t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#?\w+;/g, ' '))
      .filter((t) => t.trim().length > 0)
      .join('\n');
    if (slideText.trim()) parts.push(slideText);
  }
  return parts.join('\n\n');
}
