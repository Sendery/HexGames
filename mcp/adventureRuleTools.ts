import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { LiveMcpForward } from './liveMcpBridge';
import { AdventureRuleRead, AdventureRuleChange, changeAdventureRules, readAdventureRules } from '../server/adventureRules';

export function registerAdventureRuleTools(server: McpServer, forward?: LiveMcpForward) {
  const json = (value: unknown) => ({content:[{type:'text' as const, text:JSON.stringify(value)}]});
  server.registerTool('get_adventure_rules', {
    description: 'Read the active adventure rulebook for PyRats master mode. Get adventureId from get_workspace_state. Returns the rulebook revision for safe edits.',
    inputSchema: AdventureRuleRead.shape,
  }, async (args) => forward ? forward('get_adventure_rules', args) : json(readAdventureRules(args.adventureId)));
  server.registerTool('change_adventure_rules', {
    description: 'Like PyRats master mode: create, edit, activate/deactivate or delete a rule, or load the PyRats starter rulebook. Use the current adventure ID and revision. Changes are shared with Compendium > Rules and can be undone.',
    inputSchema: AdventureRuleChange.shape,
  }, async (args) => forward ? forward('change_adventure_rules', args) : json(changeAdventureRules(args)));
}
