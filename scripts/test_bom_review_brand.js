const assert = require('node:assert/strict');
const E = require('../v3-cloudbase/web/assets/bom-review-engine.js');
const X = require('../v3-cloudbase/web/assets/vendor/xlsx.full.min.js');
const headers = ['序号','物料编码','物料名称','型号','参数描述','位号','数量','单位','封装','品牌','备注','DNP'];
const mos = {'物料名称':'场效应管','型号':'2N7002T','位号':'Q2','数量':1,'封装':'SOT-523','参数描述':'MOSFET，N沟道，60V，300mA，导通电阻 2Ω'};
function review(rows, columns=headers) {
  const wb=X.utils.book_new();
  const data=[...Array.from({length:4},()=>[]),columns,...rows.map(row=>columns.map(k=>row[k]??''))];
  X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet(data),'单板BOM');
  return E.analyze(E.readWorkbook(wb,X));
}
const rows=Array.from({length:29},(_,i)=>({...mos,'位号':'Q'+(100+i),'品牌':'测试厂商'}));
const result=review([...rows,mos]);
assert.equal(result.auditCounts.abnormal,1);
const issue=result.coreIssues[0];
assert.deepEqual([issue.rule,issue.refs,issue.cell,issue.model,issue.outcome],['BRAND_MISSING','Q2','J35','2N7002T','conflict']);
assert.deepEqual(result.rowAudits.at(-1).abnormalFields,['品牌']);
assert.equal(result.categoryCounts.brand,1);
for(const brand of ['', ' ', '\u200b', '—', '待补充','待定','国产','客户邮寄','未知','Ｎ／Ａ','#N/A','TBD','unknown','无品牌']){
  assert(review([{...mos,'品牌':brand}]).coreIssues.some(c=>c.rule==='BRAND_MISSING'),brand);
}
const optionalNames=[
  '陶瓷电容器','贴片电容(MLCC)','MLCC','贴片型铝电解电容','钽电容','超级电容','安规电容','电容阵列',
  '厚膜电阻','贴片电阻','绕线插装电阻','压敏电阻','NTC热敏电阻','光敏电阻','排阻',
  '贴片电感','绕线电感','常规电感','功率电感','共模电感','共模滤波电感','射频电感','色环/插件电感',
  'Power Inductor','Tantalum Capacitor','Chip Resistor','主板PCB','PCB板','屏蔽罩','屏蔽罩底框'
];
for(const name of optionalNames){
  const r=review([{'物料名称':name,'位号':'L3','型号':'PART','数量':1}]);
  assert(r.checks.some(c=>c.rule==='BRAND_EXEMPT'),name);
  assert.equal(r.categoryCounts.brand,0,name);
}
for(const name of ['片式磁珠','共模滤波器','晶体','PCB连接器','模组PCBA','屏蔽罩夹','单片机','贴片晶振','二极管','排针','电容触摸芯片','电感式传感器']){
  const r=review([{'物料名称':name,'位号':'L1','型号':'PART','数量':1,'封装':'SL0402','参数描述':'负载电容 18pF'}]);
  assert(r.coreIssues.some(c=>c.rule==='BRAND_MISSING'),name);
}
const noBrand=headers.filter(k=>k!=='品牌');
const optionalRows=optionalNames.map((name,i)=>({'物料名称':name,'型号':'PART-'+i,'位号':'X'+(i+1),'数量':1}));
assert.equal(review(optionalRows,noBrand).checks.filter(c=>c.rule==='BRAND_EXEMPT').length,optionalRows.length);
const mixed=review([...optionalRows,mos],noBrand);
assert.equal(mixed.checks.filter(c=>c.rule==='BRAND_UNMAPPED').length,1);
assert.match(mixed.coreIssues.find(c=>c.rule==='BRAND_COLUMN').message,/1 行必填品牌.*Q2/);
for(const spec of ['类别：功率电感，电感量：10uH','铝电解电容 47uF 25V','类别：PCB，板厚1.0mm','类别：屏蔽罩']){
  assert(review([{'参数描述':spec,'型号':'PART','位号':'X1'}]).checks.some(c=>c.rule==='BRAND_EXEMPT'),spec);
}
for(const spec of ['负载电容 18pF','导通电阻：2Ω','片式磁珠 120Ω@100MHz']){
  assert(review([{'参数描述':spec,'型号':'PART','位号':'X1'}]).checks.some(c=>c.rule==='BRAND_MISSING'),spec);
}
const optionalWithConflict=review([{'物料名称':'功率电感','型号':'10uH','位号':'L2','数量':2,'参数描述':'电感值：22uH','品牌':'待定'}]);
assert(!optionalWithConflict.coreIssues.some(c=>c.rule==='BRAND_MISSING'));
assert(optionalWithConflict.coreIssues.some(c=>c.rule==='QUANTITY_REF'));
assert(optionalWithConflict.coreIssues.some(c=>c.rule==='VALUE_CONFLICT'));
const unmapped=review([mos,{...mos,'位号':'Q3'}],noBrand);
assert.equal(unmapped.fileCounts.abnormal,1);
assert.equal(unmapped.coreIssues[0].rule,'BRAND_COLUMN');
assert.equal(unmapped.auditCounts.abnormal,0);
assert.equal(review([{'型号':'0R SR0402','位号':'L3'}],noBrand).fileCounts.abnormal,0);
for(const alias of ['品牌','制造商','厂商','Manufacturer','Brand']){
  const r=review([{...mos,[alias]:'Silergy(矽力杰)'}],headers.map(k=>k==='品牌'?alias:k));
  assert(r.checks.some(c=>c.rule==='BRAND_PRESENT'),alias);
  assert.equal(r.auditCounts.abnormal,0);
}
assert(!review([{...mos,DNP:'是'}]).checks.some(c=>c.rule==='BRAND_MISSING'));
assert(review([{...mos,'备注':'替代料'}]).coreIssues.some(c=>c.rule==='BRAND_MISSING'));
assert.equal(review([{...mos,'数量':2}]).coreIssues.length,2);
console.log('PASS: required brand, exemptions, aliases, missing column, placeholders and simultaneous errors');
