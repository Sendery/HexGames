import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { AudioSessionId, audioProxy } from '../server/audioProxy';
import { sessionStore } from '../server/sessionStore';
import type { LiveMcpForward } from './liveMcpBridge';

function json(value:unknown,isError=false):CallToolResult {
  return {isError,content:[{type:'text',text:JSON.stringify(value,null,2)}]};
}

export function registerAudioTools(server:McpServer,forward?:LiveMcpForward) {
  server.registerTool('get_pyrats_audio_status',{
    title:'Check the local PyRats audio service',
    description:'Checks whether local audio is enabled and reachable. Never starts recording or returns transcripts.',
    annotations:{readOnlyHint:true},
    inputSchema:z.strictObject({}),
  },async()=>forward ? forward('get_pyrats_audio_status',{}) : json(await audioProxy.status()));

  server.registerTool('delete_pyrats_audio_session',{
    title:'Delete a PyRats recording session',
    description:'With explicit master authorization, delete the specified consented recording session from the current room. Use the recording ID supplied by the recording device; this tool does not discover sessions, activate a microphone, upload raw PCM, or reveal transcripts.',
    annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:true},
    inputSchema:z.strictObject({id:AudioSessionId}),
  },async({id})=>{
    if (forward) return forward('delete_pyrats_audio_session',{id});
    const reply=await audioProxy.remove(id,{room:sessionStore.getRoomCode(),access:'mcp'},true);
    return json(reply.body,reply.status>=400);
  });
}
