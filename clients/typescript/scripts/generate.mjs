// Generate src/schema.ts from the contract. With --check, only compare.
import { readFile, writeFile } from 'node:fs/promises';
import openapiTS, { astToString } from 'openapi-typescript';
import ts from 'typescript';

const contract = new URL('../../../backend/openapi.json', import.meta.url);
const target = new URL('../src/schema.ts', import.meta.url);
const blob = ts.factory.createTypeReferenceNode('Blob');
const nodes = await openapiTS(contract, {
  alphabetize: true,
  transform: (schema) => (schema.format === 'binary' ? blob : undefined),
});
const source = `// Generated from backend/openapi.json by \`pnpm generate\`. Do not edit.\n${astToString(nodes)}`;
if (process.argv.includes('--check')) {
  if ((await readFile(target, 'utf8').catch(() => '')) !== source) {
    console.error('src/schema.ts is out of date: run `pnpm generate`.');
    process.exit(1);
  }
} else {
  await writeFile(target, source);
}
