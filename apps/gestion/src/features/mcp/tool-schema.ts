import type { StandardSchemaWithJSON } from '@modelcontextprotocol/server';
import { z } from 'zod';

/** JSON Schema de lo que no se puede escribir en JSON: ninguna instancia lo cumple. */
const NOTHING = { not: {} };

type JsonObject = Record<string, unknown>;

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNothing(value: unknown): boolean {
  return isJsonObject(value) && Object.keys(value).length === 1 && isJsonObject(value.not);
}

/**
 * Saca de cada `anyOf` las ramas imposibles. Los montos del core (`AmountSchema`) aceptan el texto
 * que escribe el usuario ("150000") o los centavos en `bigint`, que JSON no tiene: al cliente MCP
 * le queda solo el texto.
 */
function prune(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(prune);
  if (!isJsonObject(node)) return node;
  const out: JsonObject = {};
  for (const [key, value] of Object.entries(node)) out[key] = prune(value);
  const anyOf = out.anyOf;
  if (!Array.isArray(anyOf)) return out;
  const options: unknown[] = anyOf.filter((option) => !isNothing(option));
  const [only] = options;
  if (options.length !== 1 || !isJsonObject(only)) return { ...out, anyOf: options };
  const { anyOf: _dropped, ...rest } = out;
  return { ...rest, ...only };
}

/** El JSON Schema de entrada de un contract del core, tal como lo publica el MCP. */
export function inputJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, {
    io: 'input',
    target: 'draft-2020-12',
    unrepresentable: 'any',
    override: ({ zodSchema, jsonSchema }) => {
      if (zodSchema._zod.def.type !== 'bigint') return;
      for (const key of Object.keys(jsonSchema)) Reflect.deleteProperty(jsonSchema, key);
      Object.assign(jsonSchema, NOTHING);
    },
  });
  const pruned = prune(json);
  return isJsonObject(pruned) ? pruned : {};
}

/**
 * Envuelve un contract Zod del core como el Standard Schema que pide `registerTool`: valida con
 * el mismo contract (los montos llegan como texto y salen en centavos) y publica un JSON Schema
 * sin los tipos que JSON no puede representar.
 */
export function toolInputSchema(schema: z.ZodType): StandardSchemaWithJSON<unknown, unknown> {
  const json = inputJsonSchema(schema);
  const standard = schema['~standard'];
  return {
    '~standard': {
      version: 1,
      vendor: 'norde',
      validate: (value) => standard.validate(value),
      jsonSchema: { input: () => json, output: () => json },
    },
  };
}
