import { Actor, ok } from '@norde/core/shared';
import { describe, expect, it, vi } from 'vitest';

import type { McpToolContext } from '../tool';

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
      'unpublish_listing',
      'set_portal_account_enabled',
    ]) {
      expect(destructive).toContain(name);
    }
  });

  it('exposes the diagnostic and configuration tools as read-only', () => {
    const readOnly = new Set(MCP_TOOLS.filter((tool) => tool.readOnly).map((t) => t.name));

    for (const name of [
      'get_system_health',
      'list_failed_jobs',
      'list_outbox_failures',
      'list_error_logs',
      'get_error_log',
      'list_background_tasks',
      'get_ai_monitoring_summary',
      'list_ai_limit_hits',
      'get_company_settings',
      'list_users',
      'get_user_permissions',
      'get_property_listings',
      'list_portal_publications',
      'validate_mercadolibre_listing',
    ]) {
      expect(readOnly).toContain(name);
    }
  });

  it('answers PortalsDisabled when the panel runs without portals', async () => {
    const actor = Actor.user('u-admin', ['portals:publish']);
    const context = { useCases: { portals: undefined }, actor } as unknown as McpToolContext;
    const publish = MCP_TOOLS.find((tool) => tool.name === 'publish_property');

    const outcome = await publish?.run(
      { propertyId: '00000000-0000-7000-8000-000000000001', portal: 'mercadolibre' },
      context,
    );

    expect(outcome?.isErr() ? outcome.error : undefined).toEqual({ type: 'PortalsDisabled' });
  });

  it('runs a portal tool with the actor and the parsed input', async () => {
    const actor = Actor.user('u-admin', ['portals:publish']);
    const execute = vi.fn(() => Promise.resolve(ok(undefined)));
    const context = {
      useCases: { portals: { unpublishListing: { execute } } },
      actor,
    } as unknown as McpToolContext;
    const unpublish = MCP_TOOLS.find((tool) => tool.name === 'unpublish_listing');
    const listingId = '00000000-0000-7000-8000-000000000002';

    const outcome = await unpublish?.run({ listingId }, context);

    expect(outcome?.isOk()).toBe(true);
    expect(execute).toHaveBeenCalledWith({ listingId }, actor);
  });
});
