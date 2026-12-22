import {describe,it,expect} from 'vitest';
import {suggestions,safeLink,reportSchema,projectPrompt,emptyState,profileSchema} from '../src/model';
describe('candidate boundaries',()=>{
 it('suggests only an unambiguous email',()=>{expect(suggestions('a@b.com')).toEqual({email:'a@b.com'});expect(suggestions('a@b.com c@d.com')).toEqual({});expect(suggestions('Nothing known')).toEqual({});});
 it('rejects executable links',()=>{expect(safeLink('javascript:alert(1)')).toBeNull();expect(safeLink('https://example.com')).toBeTruthy();});
 it('rejects incomplete and malformed reports',()=>{expect(reportSchema.safeParse({title:'Project'}).success).toBe(false);expect(reportSchema.safeParse('no').success).toBe(false);});
 it('accepts a complete report and rejects unexpected claims fields',()=>{const report={title:'Demo',repository:'https://github.com/a/b',overview:'Demo',functionality:[],technologies:[],architecture:'Unknown',implementation:'Unknown',decisions:[],challenges:[],security:'Unknown',performance:'Unknown',testing:'Unknown',limitations:[],personalContributions:[],sources:[{path:'README.md',claim:'Demo'}]};expect(reportSchema.safeParse(report).success).toBe(true);expect(reportSchema.safeParse({...report,inventedMetrics:10}).success).toBe(false);});
 it('creates independent empty profiles',()=>{const a=emptyState();a.profile.name='A';expect(emptyState().profile.name).toBe('');expect(profileSchema.safeParse(a.profile).success).toBe(true);});
 it('requires secure repository links for prompts',()=>{expect(()=>projectPrompt('javascript:bad','')).toThrow();expect(projectPrompt('https://github.com/user/repo','Me')).toContain('never infer authorship');});
});
