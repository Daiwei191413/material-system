const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const E=require('../v3-cloudbase/web/assets/bom-review-engine.js');
const X=require('../v3-cloudbase/web/assets/vendor/xlsx.full.min.js');
const out=process.env.BOM_REVIEW_MATERIAL_OUTPUT||'D:/研发电子ＢＯＭ工具 2/交互资料/测试/2026-11-04-物料编码审查';
assert(/^D:[\\/]/i.test(out));
// The correct code is a historical test fixture; the wrong code is deliberately
// fabricated. Neither is evidence of the contents of the user's current file.
const correctCode='1-CR-04-00009',wrongCode='1-CR-04-00999';
const row={'物料编码':wrongCode,'物料名称':'贴片晶体','型号':'WN4026M00018T5074006','封装':'SMD-2016_4P','参数描述':'频率：26MHz；负载电容：18pF','品牌':'受控测试品牌','位号':'Y4','数量':1};
const standard={material_code:correctCode,model:row['型号'],package:'SMD2016-4P',specification:row['参数描述'],brand:row['品牌'],name:'贴片晶体'};
function document(rows,context,headers=E.FIELDS){const wb=X.utils.book_new();X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet([headers,...rows.map(r=>headers.map(h=>r[h]??''))]),'BOM');return E.readWorkbook(wb,X,{name:'controlled-material-code.xlsx',reviewContext:context});}
function run(rows=[row],records=[standard],status='ready',context,headers){return E.analyze(document(rows,context,headers),document(rows),{materialLibrary:{status,records,source:'公司标准库（受控测试）'}});}
function codeChecks(r){return r.checks.filter(c=>/^MATERIAL_CODE|^MATERIAL_LIBRARY/.test(c.rule));}
function expect(r,rule,outcome){const c=codeChecks(r).find(c=>c.rule===rule);assert(c,rule+' missing: '+JSON.stringify(codeChecks(r)));assert.equal(c.outcome,outcome,rule);return c;}
function manualContext(r){const source=document([r]);return {details:[],records:[{schema:1,ref:r['位号'],signature:E.rowSignature(r),sourceSignature:E.sourceSignature(source,r['位号']),details:[],entries:['model','package'].map(kind=>({kind,confirmed:true,resolved:true,reason:'本次人工确认'+kind,action:'按实际器件资料确认',time:'2026-11-04T10:00:00+08:00',note:''}))}]};}
const passed=[];
function test(name,fn){fn();passed.push(name);}
const mcu = {'物料编码':'1-1C-03-00031','型号':'N32WB031KEQ6-2','封装':'QFN32_N32WB031KEQ6','位号':'U11','数量':1};
const mcuRecord = {material_code:'1-IC-03-00031',model:mcu['型号'],package:'QFN32'};
test('U11 shows the exact character and suggested code, then passes after a code-only edit',()=>{
  const result = run([mcu],[mcuRecord]);
  const issue = expect(result,'MATERIAL_CODE_CONFLICT','conflict');
  assert.equal(issue.suggestedCode,mcuRecord.material_code);
  assert.match(issue.message,/第3位 数字 1 → 字母 I/);
  assert.equal(result.rowAudits[0].status,'abnormal');
  expect(run([{...mcu,'物料编码':issue.suggestedCode}],[mcuRecord]),'MATERIAL_CODE_MATCH','passed');
});
test('a similar-looking code alone cannot prove a footprint or component match',()=>{
  for (const footprint of ['QFN48_N32WB031KEQ6','QFN32_OTHER123','QFN32_N32WB031KEQ6-3','QFN32_5X5','QFN32_N32WB031KEQ6_0.5','']) {
    const issue = expect(run([{...mcu,'封装':footprint}],[mcuRecord]),'MATERIAL_CODE_UNKNOWN','pending');
    assert(!issue.suggestedCode);
    assert(issue.expected.includes(mcuRecord.material_code));
  }
  const other = {...mcuRecord,material_code:'1-IC-03-00032',package:'QFN48'};
  expect(run([mcu],[mcuRecord,other]),'MATERIAL_CODE_CANDIDATES','pending');
  expect(run([mcu],[mcuRecord,{...other,material_code:mcuRecord.material_code,model:'OTHER'}]),'MATERIAL_CODE_UNKNOWN','pending');
  expect(run([mcu],[mcuRecord],'loading'),'MATERIAL_LIBRARY_UNAVAILABLE','pending');
});
test('zero and letter O are distinguished even for exact package matches',()=>{
  const input = {...mcu,'物料编码':'1-IC-03-0O031','封装':'QFN32'};
  const issue = expect(run([input],[mcuRecord]),'MATERIAL_CODE_CONFLICT','conflict');
  assert.match(issue.message,/第10位 字母 O → 数字 0/);
});
test('unique model and normalized package reverse lookup detects fabricated Y4 wrong code',()=>{const r=run();const c=expect(r,'MATERIAL_CODE_CONFLICT','conflict');assert.equal(c.expected,correctCode);assert.equal(c.observed,wrongCode);assert(c.message.includes(correctCode)&&c.message.includes(wrongCode));assert.equal(r.rowAudits[0].status,'abnormal');assert.equal(r.rowAudits[0].materialCode,wrongCode);assert(r.rowAudits[0].materialCandidates.some(m=>m.code===correctCode));});
test('direct matching code and package alias are verified',()=>{const r=run([{...row,'物料编码':correctCode}]);expect(r,'MATERIAL_CODE_MATCH','passed');assert.equal(r.rowAudits[0].status,'normal');});
test('existing wrong code with different record still conflicts when reverse identity is unique',()=>{const r=run([row],[standard,{...standard,material_code:wrongCode,model:'OTHER-CRYSTAL'}]);const c=expect(r,'MATERIAL_CODE_CONFLICT','conflict');assert(c.message.includes('OTHER-CRYSTAL'));});
test('unknown model and code remain pending without guessing from brand',()=>{const r=run([{...row,'型号':'UNREGISTERED-CRYSTAL'}]);expect(r,'MATERIAL_CODE_UNKNOWN','pending');assert(!codeChecks(r).some(c=>c.outcome==='conflict'||c.outcome==='passed'));});
test('model suffix or custom package alias is not a fuzzy reverse match',()=>{for(const patch of [{'型号':row['型号']+'-ALIAS'},{'封装':'CRYSTAL-CUSTOM-PAD'}]){const r=run([{...row,...patch}]);assert(codeChecks(r).some(c=>c.outcome==='pending'));assert(!codeChecks(r).some(c=>c.outcome==='conflict'||c.outcome==='passed'));}});
test('current code with an unproven model alias is pending rather than declared wrong',()=>{const r=run([{...row,'物料编码':correctCode,'型号':row['型号']+'-ALIAS'}]);expect(r,'MATERIAL_CODE_IDENTITY','pending');assert.equal(r.auditCounts.abnormal,0);});
test('conflicting duplicate code records cannot give a pass',()=>{const r=run([{...row,'物料编码':correctCode}],[standard,{...standard,model:'DIFFERENT-MODEL'}]);expect(r,'MATERIAL_CODE_AMBIGUOUS','pending');assert(!codeChecks(r).some(c=>c.outcome==='passed'));});
test('multiple codes for the same model and package require review',()=>{const r=run([row],[standard,{...standard,material_code:'1-CR-04-00010'}]);expect(r,'MATERIAL_CODE_CANDIDATES','pending');assert.equal(new Set(r.rowAudits[0].materialCandidates.map(m=>m.code)).size,2);assert.equal(r.auditCounts.abnormal,0);});
test('exactly duplicated library records do not create false ambiguity',()=>{const r=run([{...row,'物料编码':correctCode}],[standard,{...standard}]);expect(r,'MATERIAL_CODE_MATCH','passed');});
test('unready library cannot turn cached records into authoritative pass or conflict',()=>{for(const status of ['pending','loading','error'])for(const code of [correctCode,wrongCode]){const r=run([{...row,'物料编码':code}],[standard],status);expect(r,'MATERIAL_LIBRARY_UNAVAILABLE','pending');assert(!codeChecks(r).some(c=>c.outcome==='passed'||c.outcome==='conflict'));}});
test('ready state with no records is not complete library evidence',()=>{const r=run([row],[]);expect(r,'MATERIAL_LIBRARY_UNAVAILABLE','pending');});
test('empty code without a library match is uncovered, while a known missing code still needs review',()=>{
  const noCode={...row,'物料编码':''};
  const blank=run([noCode],[{...standard,model:'OTHER-MODEL'}]);
  expect(blank,'MATERIAL_CODE_MISSING','coverage');
  assert.equal(blank.rowAudits[0].status,'normal');
  assert(blank.rowAudits[0].uncovered.some(note=>note.includes('编码空白')));
  expect(run([noCode]),'MATERIAL_CODE_MISSING','pending');
  const missing=run([row],[standard],'ready',undefined,E.FIELDS.filter(f=>f!=='物料编码'));
  assert.equal(expect(missing,'MATERIAL_CODE_COLUMN','pending').key,'');
  assert(missing.fileCounts.unverified>0);
});
test('model and package confirmations do not waive company code problems',()=>{const conflict=run([row],[standard],'ready',manualContext(row));expect(conflict,'MATERIAL_CODE_CONFLICT','conflict');for(const [input,status,rule] of [[{...row,'物料编码':''},'ready','MATERIAL_CODE_MISSING'],[row,'error','MATERIAL_LIBRARY_UNAVAILABLE']]){const r=run([input],[standard],status,manualContext(input));expect(r,rule,'pending');assert.notEqual(r.rowAudits[0].status,'confirmed');}});
test('QFN custom footprint naming differences are not physical conflicts',()=>{const input={...row,'物料编码':'1-IC-06-00013','型号':'TP6310','封装':'QFN48-0_35-5_0X5_0HS3_8-H0_9','位号':'U1'};const lib={...standard,material_code:input['物料编码'],model:'TP6310',package:'QFN48-5x5-0.35'};const r=run([input],[lib]);expect(r,'MATERIAL_CODE_IDENTITY','pending');assert(!codeChecks(r).some(c=>c.outcome==='conflict'));});
test('alternate code with exact QFN text does not override current-code custom-footprint alias evidence',()=>{const input={...row,'物料编码':'1-IC-06-00013','型号':'TP6310','封装':'QFN48-5x5-0.35','位号':'U1'};const current={...standard,material_code:input['物料编码'],model:'TP6310',package:'QFN48-0_35-5_0X5_0HS3_8-H0_9'};const other={...current,material_code:'1-IC-06-00014',package:'QFN48-5x5-0.35'};const r=run([input],[current,other]);expect(r,'MATERIAL_CODE_IDENTITY','pending');assert(!codeChecks(r).some(c=>c.outcome==='conflict'||c.outcome==='passed'));assert.equal(r.rowAudits[0].materialCode,input['物料编码']);});
test('explicit metric labels cannot establish a physical conflict with an unlabelled chip size',()=>{for(const pkg of ['0603 Metric','0603公制']){const input={...row,'物料编码':'1-R-01-00001','型号':'RC-PART','封装':pkg,'位号':'R1'};const lib={...standard,material_code:input['物料编码'],model:'RC-PART',package:'0201'};const r=run([input],[lib]);expect(r,'MATERIAL_CODE_IDENTITY','pending');assert(!codeChecks(r).some(c=>c.outcome==='conflict'||c.outcome==='passed'));}});
test('explicit metric chip size is not an unlabelled 0603 identity for reverse or direct lookup',()=>{const lib={...standard,material_code:'1-R-01-00001',model:'RC-PART',package:'0603'};for(const code of ['1-R-01-00999',lib.material_code]){const input={...row,'物料编码':code,'型号':'RC-PART','封装':'0603 Metric','位号':'R1'};const r=run([input],[lib]);expect(r,code===lib.material_code?'MATERIAL_CODE_IDENTITY':'MATERIAL_CODE_UNKNOWN','pending');assert(!codeChecks(r).some(c=>c.outcome==='conflict'||c.outcome==='passed'));}});
test('different numeric chip packages are explicit code identity conflicts',()=>{const input={...row,'物料编码':'1-R-01-00001','型号':'RC-PART','封装':'SR0402','位号':'R1'};const lib={...standard,material_code:input['物料编码'],model:'RC-PART',package:'0603'};expect(run([input],[lib]),'MATERIAL_CODE_PACKAGE_CONFLICT','conflict');});
test('analysis does not mutate workbook rows or library records',()=>{const primary=document([row]);const source=document([row]);const library={status:'ready',records:[standard],source:'公司标准库'};const before=JSON.stringify([primary,source,library]);E.analyze(primary,source,{materialLibrary:library});assert.equal(JSON.stringify([primary,source,library]),before);});
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'material-code-unit-results.json'),JSON.stringify({scope:'controlled fixtures; not the user current BOM',historicalFixtureCode:correctCode,fabricatedWrongCode:wrongCode,passed:passed.length,cases:passed},null,2));
console.log('PASS: '+passed.length+' material-code audit cases');
