import express from 'express';
import type { Express, Request, Response, NextFunction } from 'express';
import { z } from 'zod';

const sessionId = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const recordingConsent = z.strictObject({consented: z.literal(true)});
const MAX_PCM = 384_000;
const LIMIT = 8;
const IDLE = 30 * 60_000;
const responseLimit = 64_000;

type WorkerReply = {status: number; body: Record<string, unknown>};
type AudioScope = {room:string; access:string};
type Entry = AudioScope & {id:string; touched:number};

function config() {
  const key = process.env.PYRATS_AUDIO_WORKER_TOKEN?.trim();
  const address = process.env.PYRATS_AUDIO_WORKER_URL?.trim();
  if (!key || !address) return null;
  try {
    const url = new URL(address);
    if (url.protocol !== 'http:' || !['127.0.0.1','[::1]'].includes(url.hostname) ||
        url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
    return {base:url.origin,key};
  } catch { return null; }
}

const unavailable = (): WorkerReply => ({status:503,body:{ok:false,error:'Local audio service unavailable.'}});
const missing = (): WorkerReply => ({status:404,body:{ok:false,error:'Recording session not found.'}});
const invalidChunk = (): WorkerReply => ({status:400,body:{ok:false,error:'Expected 16 kHz mono signed16 LE PCM (8000–384000 bytes).'}});

async function call(path: string, method: string, body?: string | Uint8Array): Promise<WorkerReply> {
  const worker = config();
  if (!worker) return unavailable();
  try {
    const response = await fetch(worker.base + path, {
      method, redirect:'error', signal:AbortSignal.timeout(5000),
      headers:{Authorization:'Bearer '+worker.key,...(body===undefined ? {} : {
        'Content-Type':typeof body==='string' ? 'application/json' : 'application/octet-stream',
      })}, body:typeof body==='string' || body===undefined ? body : Uint8Array.from(body),
    });
    if (response.status === 204) return {status:200,body:{ok:true}};
    const reader = response.body?.getReader();
    if (!reader) return unavailable();
    const parts:Uint8Array[] = [];
    let length=0;
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      length+=result.value.byteLength;
      if (length>responseLimit) { void reader.cancel().catch(()=>{}); return unavailable(); }
      parts.push(result.value);
    }
    const value = JSON.parse(Buffer.concat(parts).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) return unavailable();
    if (!response.ok) {
      // Do not leak diagnostics or potentially quoted recognition text from worker failures.
      const error = ({
        400:'Invalid recording request.',404:'Recording session or chunk not found.',
        409:'Chunk already exists with different audio.',413:'Audio chunk is too large.',
        415:'Invalid audio format.',422:'Invalid recording data.',
        429:'Audio capacity reached. Try again shortly.',
      } as Record<number,string>)[response.status];
      return error ? {status:response.status,body:{ok:false,error}} : unavailable();
    }
    return {status:response.status,body:value};
  } catch { return unavailable(); }
}

class AudioProxy {
  private entries=new Map<string,Entry>();
  private creating=0;

  async status() {
    const enabled=Boolean(config());
    const health=enabled ? await call('/health','GET') : null;
    return {enabled,available:health?.status===200 && health.body.ok===true};
  }
  async start(scope:AudioScope) {
    this.prune(scope.room);
    if (this.entries.size + this.creating >= LIMIT) return {status:429,body:{ok:false,error:'Recording capacity reached.'}};
    this.creating++;
    try {
      const reply = await call('/api/session','POST', JSON.stringify({room:scope.room,consented:true}));
      if (reply.status >= 400) return reply;
      const parsed = sessionId.safeParse(reply.body.id);
      if (!parsed.success) return unavailable();
      this.entries.set(parsed.data,{...scope,id:parsed.data,touched:Date.now()});
      return {status:reply.status,body:{id:parsed.data}};
    } finally { this.creating--; }
  }
  find(id:string,scope:AudioScope, gmOverride=false) {
    this.prune(scope.room);
    const entry=this.entries.get(id);
    return entry && entry.room===scope.room && (gmOverride || entry.access===scope.access) ? entry : null;
  }
  async chunk(id:string,seq:number,scope:AudioScope,pcm?:Buffer) {
    const entry=this.find(id,scope);
    if (!entry) return missing();
    entry.touched=Date.now();
    const reply=await call('/api/session/'+id+'/chunks/'+seq,pcm ? 'POST' : 'GET',pcm);
    if (reply.status>=400) return reply;
    const parsed=z.object({
      status:z.enum(['queued','quick','done','error']),seq:z.literal(seq),
      // The worker sends prefiltered game-only fields separately from its raw text.
      classification:z.enum(['game','unrelated','unknown']).nullable(),
      quickGameText:z.string().nullable().optional(),gameText:z.string().nullable().optional(),
    }).safeParse(reply.body);
    if (!parsed.success) return unavailable();
    const value=parsed.data;
    const preview=value.quickGameText?.trim() || null;
    const showPreview=value.status==='quick' && preview!==null &&
      (value.classification===null || value.classification==='game');
    const finalGame=value.status==='done' && value.classification==='game';
    return {status:reply.status,body:{status:value.status,seq:value.seq,
      classification:showPreview ? 'game':value.classification,
      quick:showPreview ? preview:null,refined:finalGame ? value.gameText??null:null}};
  }
  async remove(id:string,scope:AudioScope,gmOverride=false) {
    if (!this.find(id,scope,gmOverride)) return missing();
    const reply=await call('/api/session/'+id,'DELETE');
    if (reply.status < 300 || reply.status===404) {
      this.entries.delete(id);
      return {status:200,body:{ok:true}};
    }
    return reply;
  }
  async discard(id:string) {
    this.entries.delete(id);
    return call('/api/session/'+id,'DELETE');
  }
  prune(room:string) {
    for (const [id,entry] of this.entries) if (entry.room!==room || Date.now()-entry.touched>=IDLE) {
      this.entries.delete(id);
      void call('/api/session/'+id,'DELETE');
    }
  }
}

export const audioProxy = new AudioProxy();
export const AudioSessionId = sessionId;

export function mountAudioProxy(app: Express, authorize: (req:Request)=>AudioScope|null) {
  function guard(req:Request,res:Response,next:NextFunction) {
    res.set('Cache-Control','no-store');
    const scope=authorize(req);
    if (!scope) {res.status(403).json({ok:false,error:'Game Master pairing required.'});return;}
    res.locals.audioScope=scope;
    next();
  }
  const respond = (res:Response, reply:WorkerReply) => { res.status(reply.status).json(reply.body); };
  app.get('/api/audio/status',guard,async (_req,res)=>{res.json(await audioProxy.status());});
  app.post('/api/audio/session',guard,express.json({limit:'1kb',inflate:false}),async (req,res)=>{
    if (!recordingConsent.safeParse(req.body).success) {
      res.status(400).json({ok:false,error:'Explicit microphone consent required.'}); return;
    }
    const scope:AudioScope=res.locals.audioScope;
    const reply=await audioProxy.start(scope);
    const current=authorize(req);
    if (!current || current.room!==scope.room || current.access!==scope.access) {
      if (typeof reply.body.id==='string') void audioProxy.discard(reply.body.id);
      res.status(403).json({ok:false,error:'Game Master pairing changed.'});return;
    }
    respond(res,reply);
  });
  const chunkPath='/api/audio/session/:id/chunks/:seq';
  function validChunk(req:Request,res:Response,next:NextFunction){
    const id=sessionId.safeParse(req.params.id);
    const seq=req.params.seq;
    if (!id.success || typeof seq!=='string' || !/^(?:0|[1-9]\d{0,4})$/.test(seq) || Number(seq)>65535) {
      res.status(400).json({ok:false,error:'Invalid recording session or chunk number.'});return;
    }
    res.locals.audioId=id.data;
    res.locals.audioSeq=Number(seq);
    next();
  }
  app.post(chunkPath,guard, validChunk, express.raw({type:'application/octet-stream',limit:MAX_PCM,inflate:false}),async (req,res)=>{
    if (!Buffer.isBuffer(req.body) || req.body.length < 8000 || req.body.length%2!==0) {
      respond(res,invalidChunk()); return;
    }
    await relayChunk(req,res,req.body);
  });
  async function relayChunk(req:Request,res:Response,pcm?:Buffer) {
    const scope:AudioScope=res.locals.audioScope;
    const reply=await audioProxy.chunk(res.locals.audioId,res.locals.audioSeq,scope,pcm);
    const current=authorize(req);
    if (!current || current.room!==scope.room || current.access!==scope.access) {
      res.status(403).json({ok:false,error:'Game Master pairing changed.'});return;
    }
    respond(res,reply);
  }
  app.get(chunkPath,guard,validChunk,(req,res)=>relayChunk(req,res));
  app.delete('/api/audio/session/:id',guard,async (req,res)=>{
    const id=sessionId.safeParse(req.params.id);
    if (!id.success) { res.status(400).json({ok:false,error:'Invalid recording session.'});return; }
    respond(res,await audioProxy.remove(id.data,res.locals.audioScope));
  });
  app.use('/api/audio', (error: unknown, _req:Request, res:Response, _next:NextFunction)=>{
    const status=error && typeof error==='object' && 'status' in error && [400,413,415].includes(Number(error.status)) ? Number(error.status):400;
    res.status(status).json({ok:false,error:'Invalid audio request body.'});
  });
}
