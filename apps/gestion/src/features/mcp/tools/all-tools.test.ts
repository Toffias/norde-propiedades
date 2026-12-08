import { describe, expect, it } from 'vitest';

import { inputJsonSchema } from '../tool-schema';
import { enabledMcpTools, MCP_TOOLS } from './all-tools';

describe('MCP_TOOLS', () => {
  it('has unique snake_case names', () => {
    const names = MCP_TOOLS.map((tool) => tool.name);

    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[a-z]+(_[a-z]+)*$/);
  });

  it.each(MCP_TOOLS.map((tool) => [tool.name, tool] as const))(
    '%s publishes an object JSON Schema without unrepresentable types',
    (_name, tool) => {
      const json = inputJsonSchema(tool.input);

      expect(json.type).toBe('object');
      expect(JSON.stringify(json)).not.toContain('"not":{}');
      expect(tool.description.length).toBeGreaterThan(20);
    },
  );

  it('never marks a read-only tool as destructive', () => {
    for (const tool of MCP_TOOLS.filter((candidate) => candidate.readOnly)) {
      expect(tool.destructive).toBe(false);
    }
  });

  it('hides the development chances tool while the chances are turned off', () => {
    const names = (developmentChances: boolean) =>
      enabledMcpTools({ developmentChances }).map((tool) => tool.name);

    expect(names(false)).not.toContain('update_development_chances');
    expect(names(true)).toContain('update_development_chances');
    expect(names(true)).toHaveLength(MCP_TOOLS.length);
  });

  it('marks trash and replace-the-list tools as destructive', () => {
    const destructive = new Set(MCP_TOOLS.filter((tool) => tool.destructive).map((t) => t.name));

    for (const name of [
      'delete_property',
      'delete_development',
      'delete_client',
      'update_property_operations',
      'change_property_tags',
      'update_client',
    ]) {
      expect(destructive).toContain(name);
    }
  });
});
