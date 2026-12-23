import {afterEach,expect,it,vi} from 'vitest';
import {geminiProvider} from '../src/ai/providers/gemini';
import {openaiProvider} from '../src/ai/providers/openai';
import {openrouterProvider} from '../src/ai/providers/openrouter';
import {providerFor} from '../src/ai/provider-registry';

const originalFetch=globalThis.fetch;
afterEach(()=>{globalThis.fetch=originalFetch;});
const reply=(body:unknown,status=200)=>({ok:status<400,status,json:async()=>body}) as Response;
const generation={instructions:'Only JSON',input:{question:'Q'},schema:{type:'object',properties:{answer:{type:'string'}},required:['answer'],additionalProperties:false},schemaName:'test',maxOutputTokens:100};

it('uses the selected adapter only and rejects unknown providers',()=>{
 expect(providerFor('gemini')).toBe(geminiProvider);expect(providerFor('openai')).toBe(openaiProvider);expect(providerFor('openrouter')).toBe(openrouterProvider);
 expect(()=>providerFor('anthropic')).toThrow(/Select/);
});
it('Gemini authenticates through its header, lists generation models and normalizes usage',async()=>{
 const fetcher=vi.fn().mockResolvedValueOnce(reply({models:[{name:'models/gemini-test',displayName:'Gemini Test',supportedGenerationMethods:['generateContent']},{name:'models/embed-test',supportedGenerationMethods:['embedContent']}]})).mockResolvedValueOnce(reply({candidates:[{finishReason:'STOP',content:{parts:[{text:'{"answer":"yes"}'}]}}],usageMetadata:{promptTokenCount:7,candidatesTokenCount:3}}));globalThis.fetch=fetcher;
 expect(await geminiProvider.listModels('test-key')).toEqual([{id:'gemini-test',name:'Gemini Test'}]);
 const output=await geminiProvider.generate('test-key','gemini-test',generation);expect(output.value).toEqual({answer:'yes'});expect(output.usage).toMatchObject({inputTokens:7,outputTokens:3});
 expect(fetcher.mock.calls[0][0]).toContain('generativelanguage.googleapis.com/v1beta/models');
 expect(fetcher.mock.calls[0][1].headers['x-goog-api-key']).toBe('test-key');
 const body=JSON.parse(fetcher.mock.calls[1][1].body);expect(body.generationConfig.responseJsonSchema).toEqual(generation.schema);expect(body.systemInstruction.parts[0].text).toBe('Only JSON');
});
it('OpenAI uses Responses structured output and reports response usage',async()=>{
 const fetcher=vi.fn().mockResolvedValueOnce(reply({data:[{id:'gpt-test'},{id:'text-embedding-test'}]})).mockResolvedValueOnce(reply({status:'completed',output:[{content:[{type:'output_text',text:'{"answer":"yes"}'}]}],usage:{input_tokens:11,output_tokens:4}}));globalThis.fetch=fetcher;
 expect(await openaiProvider.listModels('test-key')).toEqual([{id:'gpt-test',name:'gpt-test'}]);
 expect((await openaiProvider.generate('test-key','gpt-test',generation)).usage).toMatchObject({inputTokens:11,outputTokens:4});
 expect(fetcher.mock.calls[1][0]).toBe('https://api.openai.com/v1/responses');
 expect(JSON.parse(fetcher.mock.calls[1][1].body).text.format).toMatchObject({type:'json_schema',strict:true});
});
it('OpenRouter selects structured text models and requires structured-capable routing',async()=>{
 const fetcher=vi.fn().mockResolvedValueOnce(reply({data:[{id:'vendor/model',name:'Model',supported_parameters:['structured_outputs'],architecture:{output_modalities:['text']}},{id:'vendor/plain',supported_parameters:[]}]})).mockResolvedValueOnce(reply({choices:[{finish_reason:'stop',message:{content:'{"answer":"yes"}'}}],usage:{prompt_tokens:13,completion_tokens:5}}));globalThis.fetch=fetcher;
 expect(await openrouterProvider.listModels('test-key')).toEqual([{id:'vendor/model',name:'Model'}]);
 expect((await openrouterProvider.generate('test-key','vendor/model',generation)).usage).toMatchObject({inputTokens:13,outputTokens:5});
 const req=fetcher.mock.calls[1][1];expect(req.headers.Authorization).toBe('Bearer test-key');expect(req.headers['X-OpenRouter-Title']).toBe('ApplyPilot');
 expect(JSON.parse(req.body).provider.require_parameters).toBe(true);
});
it('normalizes rejected credentials, malformed responses and network failures without leaking keys',async()=>{
 globalThis.fetch=vi.fn().mockResolvedValue(reply({},401));await expect(openaiProvider.listModels('private-key')).rejects.toThrow(/rejected the API key/);
 globalThis.fetch=vi.fn().mockResolvedValue(reply({choices:[{finish_reason:'stop',message:{content:'not json'}}]}));await expect(openrouterProvider.generate('private-key','vendor/model',generation)).rejects.toThrow(/malformed JSON/);
 globalThis.fetch=vi.fn().mockRejectedValue(Error('private-key leaked'));await expect(geminiProvider.listModels('private-key')).rejects.not.toThrow(/private-key/);
});
