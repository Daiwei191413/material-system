(function(){
  'use strict';
  var E=window.BOMReview;
  if(!E)return;
  var state={primary:null,source:null,result:null,roles:{},bindings:{},serial:{primary:0,source:0},last:null,librarySignature:'',edits:[],undo:[],revision:0};
  function el(id){return document.getElementById(id);}
  function html(v){return E.text(v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function message(s,cls){el('reviewMessage').textContent=s;el('reviewMessage').className='review-message '+(cls||'');}
  function materialSnapshot(){
    var sync=window.BOM_STANDARD_SYNC||{};
    var records=[].concat(window.materialDB_standard||[],window.materialDB_rf_inductor||[]).map(function(m){return {material_code:E.text(m.material_code||m['物料编码']),model:E.text(m.model||m['型号']),package:E.text(m.package||m['封装']),specification:E.text(m.specification||m['参数描述']),brand:E.text(m.brand||m['品牌']),name:E.text(m.name||m['物料名称'])};});
    return {status:sync.status||'pending',source:'公司标准库（含射频指定件）',records:records};
  }
  function libraryChanged(){return !!state.result&&state.librarySignature!==JSON.stringify(materialSnapshot());}
  function invalidate(){
    state.revision++;if(el('reviewEditDialog'))el('reviewEditDialog').close();if(el('reviewBomDialog'))el('reviewBomDialog').close();
    state.result=null;el('reviewExport').disabled=true;el('reviewResults').hidden=true;
    if(el('reviewExportBom'))el('reviewExportBom').disabled=true;
    el('reviewRun').disabled=!state.primary;
    message(state.primary?'输入或设置已变化，请重新审查。':'请上传待审查线下BOM。','stale');
  }
  async function digest(bytes){
    if(window.crypto&&crypto.subtle){var hash=await crypto.subtle.digest('SHA-256',bytes);return Array.from(new Uint8Array(hash)).map(function(b){return b.toString(16).padStart(2,'0');}).join('');}
    return '无法生成SHA256；本次独立会话 '+Date.now();
  }
  function editor(side){
    var item=state[side], host=el(side==='primary'?'reviewPrimaryConfig':'reviewSourceConfig');
    if(!item){host.innerHTML='';return;}
    var d=item.doc;
    host.innerHTML='<div class="review-file-meta">'+html(d.name)+' · '+d.rows.length+'行物料<br>SHA256：'+html(d.hash)+'</div>'
      +'<details class="review-details"><summary>文件识别设置（已自动识别，一般无需修改）</summary>'
      +'<div class="review-config"><label>工作表 <select data-review-sheet="'+side+'">'+item.wb.SheetNames.map(function(n){return '<option '+(n===d.sheet?'selected':'')+'>'+html(n)+'</option>';}).join('')+'</select></label>'
      +'<label>表头行 <input type="number" min="1" value="'+d.headerRow+'" data-review-header="'+side+'"></label></div><div class="review-map">'
      +E.FIELDS.map(function(f){return '<label>'+html(f)+'<select data-review-map="'+side+'" data-field="'+html(f)+'"><option value="-1">未映射</option>'+d.headers.map(function(h,i){return '<option value="'+i+'" '+(d.mapping[f]===i?'selected':'')+'>'+E.column(i)+' · '+html(h||'(空表头)')+'</option>';}).join('')+'</select></label>';}).join('')+'</div></details>';
  }
  function parseItem(side,opts){
    var item=state[side];if(!item)return;
    item.valid=false;
    item.doc=E.readWorkbook(item.wb,XLSX,Object.assign({name:item.name,hash:item.hash,reviewContext:item.reviewContext},opts||{}));
    item.valid=true;
    editor(side);invalidate();if(side==='primary')preview();
  }
  async function load(side,file){
    var sequence=++state.serial[side];state[side]=null;invalidate();editor(side);
    if(side==='primary'){state.roles={};state.bindings={};state.edits=[];state.undo=[];updateEditStatus();el('reviewActuals').value='';preview();}
    if(!file)return;
    try{
      message('正在读取 '+file.name+'…');
      if(typeof XLSX==='undefined')throw new Error('Excel读取组件未加载，请刷新后重试');
      var bytes=await file.arrayBuffer(), hash=await digest(bytes);
      if(sequence!==state.serial[side])return;
      var wb=XLSX.read(bytes,{type:'array',cellStyles:true});
      state[side]={wb:wb,name:file.name,hash:hash};
      parseItem(side);
      message('已读取文件并自动识别字段，可以开始审查。');
    }catch(error){if(sequence!==state.serial[side])return;state[side]=null;editor(side);invalidate();message('读取失败：'+error.message,'error');}
  }
  function preview(){
    var host=el('reviewRowBody'), d=state.primary&&state.primary.doc;
    if(!d){host.innerHTML='';el('reviewPreviewInfo').textContent='';return;}
    var term=el('reviewRowSearch').value.trim().toLowerCase();
    var rows=d.rows.filter(function(r){return !term||String(r.row)===term||E.text(r.values['位号']).toLowerCase().includes(term)||E.text(r.values['型号']).toLowerCase().includes(term);});
    el('reviewPreviewInfo').textContent='共'+d.rows.length+'行，当前显示'+Math.min(rows.length,100)+'/'+rows.length+'行；审查处理全部数据。可搜索原行号或位号设置行类别。';
    host.innerHTML=rows.slice(0,100).map(function(r){return '<tr><td>'+r.row+'</td><td>'+html(r.values['位号'])+'</td><td>'+html(r.values['型号'])+'</td><td>'+html(r.values['数量'])+'</td><td><select data-review-role="'+html(r.key)+'">'+[['auto','自动识别'],['main','主料'],['alternative','替代料'],['nonplacement','PCB/配件/非贴片']].map(function(pair){return '<option value="'+pair[0]+'" '+((state.roles[r.key]||'auto')===pair[0]?'selected':'')+'>'+pair[1]+'</option>';}).join('')+'</select></td><td><input data-review-binding="'+html(r.key)+'" value="'+html(state.bindings[r.key]||'')+'" placeholder="替代料关联位号" aria-label="第'+r.row+'行关联位号"></td></tr>';}).join('');
  }
  function actuals(){
    return el('reviewActuals').value.split(/\n/).map(function(line){return line.trim();}).filter(Boolean).map(function(line,i){
      var parts=line.split('|').map(function(s){return s.trim();});
      if(parts.length!==4||!E.refs(parts[0]).values.length||E.refs(parts[0]).invalid.length||!E.value(parts[1])||!E.packageInfo(parts[2])||!E.packageInfo(parts[2]).key||!parts[3])throw new Error('装配说明第'+(i+1)+'行格式应为：位号 | 实际型号/数值 | 封装 | 确认原因');
      return {refs:parts[0],model:parts[1],package:parts[2],reason:parts[3]};
    });
  }
  function run(){
    if(!state.primary)return;
    if(!state.primary.valid||(state.source&&!state.source.valid)){invalidate();message('字段设置无效，请修正后再审查。','error');return;}
    try{
      var library=materialSnapshot();
      state.result=E.analyze(state.primary.doc,state.source&&state.source.doc,{roles:state.roles,bindings:state.bindings,actuals:actuals(),materialLibrary:library});
      state.librarySignature=JSON.stringify(library);
      el('reviewResults').hidden=false;el('reviewExport').disabled=false;
      el('reviewExportBom').disabled=!state.edits.length;
      var r=state.result, files=r.fileCounts||{abnormal:0,unverified:0};
      var duplicateOption=el('reviewFilter').querySelector('option[value=duplicates]');if(duplicateOption)duplicateOption.textContent='同料归一化（'+(r.duplicateGroups||[]).length+'组）';
      el('reviewSummary').innerHTML=[
        [r.auditCounts.total,'物料行','review-total','all'],
        [r.auditCounts.normal,'未发现异常','review-pass','normal'],
        [r.auditCounts.confirmed||0,'人工已确认','review-confirmed','confirmed'],
        [r.auditCounts.unverified,'待核实','review-unverified','unverified'],
        [r.auditCounts.abnormal,'明确冲突','review-abnormal','abnormal']
      ].map(function(item){return '<button type="button" class="review-metric review-metric-button '+item[2]+'" data-review-filter="'+item[3]+'" aria-label="查看'+item[1]+'明细"><strong>'+item[0]+'</strong><span>'+item[1]+'</span></button>';}).join('');
      var conflicts=r.auditCounts.abnormal+(files.abnormal||0), pending=r.auditCounts.unverified+(files.unverified||0);
      var wrongCodes=r.coreIssues.filter(function(check){return check.rule==='MATERIAL_CODE_CONFLICT';});
      var missingBrands=r.coreIssues.filter(function(check){return check.rule==='BRAND_MISSING';});
      var brandColumn=r.coreIssues.find(function(check){return check.rule==='BRAND_COLUMN';});
      el('reviewConclusion').className='review-result-note '+(conflicts?'review-result-fail':pending?'review-result-pending':'review-result-pass');
      el('reviewConclusion').innerHTML='<strong>'+html(conflicts?'存在明确冲突，请修正后复审':pending?'存在待核实事项':'本次检查未发现异常')+'</strong>'
        +(wrongCodes.length?'<details open><summary><strong>物料编码错误 '+wrongCodes.length+' 项</strong></summary><ul>'+wrongCodes.map(function(check){
          return '<li><button type="button" class="review-action-link" data-review-evidence="'+html(check.id)+'">第'+html(check.row)+'行 '+html(check.refs)+'</button> '+html(check.cell)+'　<strong>'+html(check.observed)+' → '+html(check.suggestedCode)+'</strong></li>';
        }).join('')+'</ul></details>':'')
        +(brandColumn?'<p><strong>'+html(brandColumn.message)+'</strong>。'+html(brandColumn.suggestion)+'</p>':'')
        +(missingBrands.length?'<details open><summary><strong>品牌缺失 '+missingBrands.length+' 项</strong></summary><ul>'+missingBrands.map(function(check){
          return '<li>第'+html(check.row)+'行 '+html(check.refs)+'　'+html(check.model)+'　<strong>'+html(check.cell)+' '+html(check.observed?'占位符“'+check.observed+'”':'品牌为空')+'</strong>　<button type="button" class="review-action-link" data-review-edit="'+html(check.key)+'" data-focus-brand>补填品牌</button></li>';
        }).join('')+'</ul></details>':'')
        +'<p>检查物料编码与型号、品牌是否填写、位号与数量，以及常规阻容感的封装。'+(r.source?'已提供原始BOM供对照。':'位号和数量按当前表核对。')+'</p>'
        +'<details><summary>查看核对范围与依据</summary><p>'+html(r.officialVerification)+'</p></details>'
        +'<p class="review-file-counts">文件范围另计：明确冲突 '+(files.abnormal||0)+' 项，待核实 '+(files.unverified||0)+' 项，不计入物料行统计。</p>';
      el('reviewFilter').value=conflicts?'abnormal':pending?'unverified':r.auditCounts.confirmed?'confirmed':'normal';
      el('reviewEvidence').hidden=true;renderResults();message('审查完成。已自动显示当前最需要处理的明细；也可点击顶部统计卡切换结果。');
    }catch(error){invalidate();message('无法完成审查：'+error.message,'error');}
  }
  var auditLabels={abnormal:'明确冲突',unverified:'待核实',normal:'未发现异常',confirmed:'人工已确认'};
  var outcomeLabels={conflict:'明确冲突',pending:'待核实',passed:'自动检查通过',confirmed:'人工已确认',coverage:'未核对'};
  function listText(value){return Array.isArray(value)?value.map(E.text).filter(Boolean).join('；'):E.text(value);}
  function confirmationText(c){return c?[c.action,c.time?'确认时间：'+c.time:''].filter(Boolean).join('；'):'';}
  function outcome(c){return c.outcome||(c.status==='matched'?'passed':c.status==='error'?'conflict':'pending');}
  function rowChecks(a){
    return a.checks||state.result.checks.filter(function(c){return a.scope==='file'?(a.checkIds||[]).indexOf(c.id)>=0:c.key===a.key;});
  }
  function rowFields(a){return (a.status==='abnormal'?a.abnormalFields:a.pendingFields||[]).join('、');}
  function rowEvidence(a){return listText(a.evidence)||Array.from(new Set(rowChecks(a).map(function(c){return c.source;}).filter(Boolean))).join('；');}
  function rowConfirmations(a){return rowChecks(a).map(function(c){return confirmationText(c.confirmation);}).filter(Boolean).join('；');}
  function renderResults(){
    if(!state.result)return;
    var filter=el('reviewFilter').value, term=el('reviewSearch').value.trim().toLowerCase();
    var rows=state.result.auditRows.filter(function(a){return (filter==='all'||a.status===filter||(filter==='duplicates'&&(a.checks||[]).some(function(c){return c.rule==='DUPLICATE_MATERIAL_ROWS';})))&&(!term||[a.refs,a.row,a.model,a.materialCode,a.brand,a.specification,a.package,a.quantity,a.inductorStatus,a.finding,rowFields(a),rowEvidence(a),a.suggestion,listText(a.uncovered),rowConfirmations(a)].join(' ').toLowerCase().includes(term));});
    el('reviewSummary').querySelectorAll('[data-review-filter]').forEach(function(card){card.classList.toggle('is-active',card.dataset.reviewFilter===filter);});
    el('reviewResultCount').textContent='共 '+state.result.document.rows+' 行物料，当前显示 '+Math.min(rows.length,500)+' / '+rows.length+' 条明细'+(rows.length>500?'；请搜索缩小范围，导出报告包含全部明细。':'');
    el('reviewResultBody').innerHTML=rows.slice(0,500).map(function(a){
      var checks=rowChecks(a), attr=checks.length?'data-review-evidence="'+html(checks[0].id)+'"':'data-review-row="'+html(a.id)+'"';
      var line='<button type="button" class="review-action-link" '+attr+'>'+(a.scope==='file'?'文件范围':'第'+html(a.row)+'行')+'</button>';
      var fields=rowFields(a), reason=(fields?'<strong>涉及字段：'+html(fields)+'</strong><br>':'')+html(a.finding||'请展开检查项查看核对范围');
      var basis=html(rowEvidence(a)||'未提供可用对照依据');
      if(a.expected)basis+='<div class="review-suggestion"><strong>对照内容：</strong>'+html(a.expected)+'</div>';
      if(a.suggestion)basis+='<div class="review-suggestion"><strong>建议：</strong>'+html(a.suggestion)+'</div>';
      return '<tr><td data-label="行号">'+line+'</td><td data-label="位号 / 型号"><strong>'+html(a.refs||'未提供位号')+'</strong><div class="review-part-model">'+html(a.model||'—')+'</div><div class="review-material-code">物料编码：'+html(a.materialCode||'未提供')+'</div>'+(a.brand?'<div>品牌：'+html(a.brand)+'</div>':'')+'<div class="review-suggestion">封装：'+html(a.package||'未提供')+'；数量：'+html(a.quantity||'未提供')+'</div></td>'
        +'<td data-label="核对结果"><span class="review-issue-badge review-'+html(a.status)+'">'+html(auditLabels[a.status]||a.status)+'</span></td><td data-label="待核对内容与原因">'+reason+'</td><td data-label="依据与建议">'+basis+'</td>'
        +'<td data-label="操作"><button type="button" class="review-detail-button" '+attr+'>查看全部检查项</button>'+(a.scope==='file'?'':'<button type="button" class="review-detail-button" data-review-edit="'+html(a.key)+'">修改本行</button>'+((state.result.duplicateGroups||[]).some(function(g){return g.rows.some(function(r){return r.key===a.key;});})?'<button type="button" class="review-detail-button" data-review-merge="'+html(a.key)+'">编辑并确认归并</button>':''))+'</td></tr>';
    }).join('')||'<tr><td colspan="6" class="review-empty">当前筛选条件下没有核对明细。</td></tr>';
  }
  function evidence(id,rowId){
    if(!state.result)return;
    var c=state.result.checks.find(function(x){return x.id===id;});
    var audit=state.result.auditRows.find(function(a){return rowId?a.id===rowId:c&&(a.scope==='file'?(a.checkIds||[]).indexOf(c.id)>=0:a.key===c.key);});
    if(!audit)return;
    var row=state.primary.doc.rows.find(function(x){return x.key===audit.key;}), checks=rowChecks(audit);
    var priority={conflict:0,pending:1,confirmed:2,passed:3,coverage:4};
    checks=checks.slice().sort(function(a,b){return priority[outcome(a)]-priority[outcome(b)];});
    el('reviewEvidence').hidden=false;
    el('reviewEvidence').innerHTML='<h4>'+(audit.scope==='file'?'文件范围':'第 '+html(audit.row)+' 行')+' · '+html(audit.refs||audit.model||'核对详情')+'</h4>'
      +'<p>已检查字段：'+html(listText(audit.checkedFields)||'请查看下方检查项')+'</p>'
      +'<p class="review-coverage"><strong>尚未覆盖：</strong>'+html(listText(audit.uncovered)||'未列出额外未覆盖项；检查结论仍以本页具体规则和依据为限。')+'</p>'
      +'<div class="review-check-list">'+checks.map(function(check){var result=outcome(check), confirmation=confirmationText(check.confirmation);return '<article class="review-check-card"><div><span class="review-issue-badge review-outcome-'+html(result)+'">'+html(outcomeLabels[result]||result)+'</span> <strong>'+html(check.field||'文件范围')+'</strong></div>'
        +'<p>'+html(check.message)+'</p><dl><dt>当前内容</dt><dd>'+html(check.observed||'未提供')+'</dd><dt>对照内容</dt><dd>'+html(check.expected||'未提供对照值')+'</dd><dt>依据</dt><dd>'+html(check.source||'未提供')+'</dd><dt>原单元格</dt><dd>'+html((check.sheet?check.sheet+'!':'')+(check.cell||'文件范围'))+'</dd><dt>建议操作</dt><dd>'+html(check.suggestion||'保留本项核对记录')+'</dd>'
        +(confirmation?'<dt>人工确认记录</dt><dd>'+html(confirmation)+'</dd>':'')+'</dl></article>';}).join('')+'</div>'
      +(row?'<details class="review-details" open><summary>原行全部字段</summary><div class="review-table-wrap"><table class="review-table review-original-table"><thead><tr><th>字段</th><th>原单元格</th><th>原始内容</th></tr></thead><tbody>'+E.FIELDS.filter(function(f){return row.cells[f];}).map(function(f){return '<tr><td>'+html(f)+'</td><td>'+html(row.cells[f])+'</td><td>'+html(row.values[f])+'</td></tr>';}).join('')+'</tbody></table></div></details>':'');
    el('reviewEvidence').scrollIntoView({behavior:'smooth',block:'nearest'});
  }
  function exportReport(){
    if(!state.result)return;
    if(libraryChanged()){invalidate();message('公司标准库资料或同步状态已变化，请重新审查后导出报告。','stale');return;}
    try{
      var r=state.result, wb=XLSX.utils.book_new(), files=r.fileCounts||{abnormal:0,unverified:0};
      var overview=[['项目','内容'],['文件',r.document.name],['文件SHA256',r.document.hash],['物料行数',r.auditCounts.total],['自动检查通过',r.auditCounts.normal],['人工已确认',r.auditCounts.confirmed||0],['待核实',r.auditCounts.unverified],['明确冲突',r.auditCounts.abnormal],['文件范围明确冲突',files.abnormal||0],['文件范围待核实',files.unverified||0],['审查结论',r.conclusion],['检查范围',r.officialVerification],['状态说明','自动检查通过仅代表当前规则覆盖的项目相符；人工确认仅适用于对应检查项；未覆盖项目见逐行明细。'],['源文件',r.source?r.source.name:'未提供'],['源文件SHA256',r.source?r.source.hash:'未提供'],['规则版本',r.version]];
      var header=['原行号','位号','型号','物料编码','规格描述','封装','数量','电感库状态','核对结果','涉及字段','具体原因','对照内容','依据','建议操作','已检查字段','尚未覆盖','人工确认记录','品牌'];
      var details=[header].concat(r.auditRows.map(function(a){return [a.scope==='file'?'文件范围':a.row,a.refs,a.model,a.materialCode||'',a.specification,a.package,a.quantity,a.inductorStatus||'',auditLabels[a.status],rowFields(a),a.finding,a.expected||'',rowEvidence(a),a.suggestion||'',listText(a.checkedFields),listText(a.uncovered),rowConfirmations(a),a.brand||''];}));
      var checkDetails=[['检查编号','原行号','位号','字段','原单元格','核对结果','当前内容','对照内容','具体原因','依据','建议操作','人工确认记录']].concat(r.checks.map(function(check){return [check.id,check.key?check.row:'文件范围',check.refs,check.field,(check.sheet?check.sheet+'!':'')+(check.cell||'文件范围'),outcomeLabels[outcome(check)],check.observed,check.expected,check.message,check.source,check.suggestion,confirmationText(check.confirmation)];}));
      [['审查结论',overview],['逐行核对明细',details],['检查项明细',checkDetails]].forEach(function(pair){var sheet=XLSX.utils.aoa_to_sheet(pair[1]);sheet['!cols']=pair[0]==='审查结论'?[{wch:25},{wch:100}]:pair[0]==='逐行核对明细'?[10,24,28,22,48,18,10,28,18,22,70,40,45,50,28,60,60,22].map(function(w){return {wch:w};}):[12,10,24,18,25,18,45,45,70,45,50,60].map(function(w){return {wch:w};});if(pair[0]!=='审查结论')sheet['!autofilter']={ref:sheet['!ref']};XLSX.utils.book_append_sheet(wb,sheet,pair[0]);});
      if(state.edits.length)window.BOMReviewEdit.appendSheet(wb,XLSX,'本次修改记录',window.BOMReviewEdit.logRows(state.edits));
      XLSX.writeFile(wb,'线下BOM审查报告_'+new Date().toISOString().replace(/[:.]/g,'-')+'.xlsx');
    }catch(error){message('报告导出失败：'+error.message,'error');}
  }
  var editSession=null,exportRevision=null;
  function updateEditStatus(){
    if(el('reviewUndo'))el('reviewUndo').disabled=!state.undo.length;
    if(el('reviewEditStatus'))el('reviewEditStatus').textContent=state.edits.length?'本次已修改 '+state.edits.length+' 次，仅保存在当前页面，刷新或重新上传前请导出。原上传文件和物料库保持不变；归并后的空行在导出文件中隐藏，当前工作簿的其他表页保留。':'可在审查明细中修改本行，或编辑并确认同料归并。';
  }
  function currentResult(){
    if(libraryChanged()){invalidate();message('公司标准库已变化，请重新审查。','stale');return false;}
    return !!state.result&&!!state.primary&&state.primary.valid;
  }
  function openEdit(key,merge){
    if(!currentResult())return;
    var d=state.primary.doc, group=merge&&(state.result.duplicateGroups||[]).find(function(g){return g.rows.some(function(r){return r.key===key;});});
    if(merge&&!group)return;
    if(group&&group.quantity===null){message('这一组的位号或数量需要先修正。请使用“修改本行”，复审后再归并。','error');return;}
    var keys=group?group.rows.map(function(r){return r.key;}):[key],rows=keys.map(function(k){return d.rows.find(function(r){return r.key===k;});});
    if(rows.some(function(r){return !r;}))return;
    editSession={revision:state.revision,keys:keys,group:group,headers:d.headers.slice()};
    var base=rows[0],fields=d.headers.map(function(h,c){var f=E.FIELDS.find(function(f){return d.mapping[f]===c;}),value=E.text(base.raw[c]);
      if(group&&f==='位号')value=group.refs.join(', ');if(group&&f==='数量')value=group.quantity;
      return '<label>'+html(h||E.column(c)+'列')+(group&&new Set(rows.map(function(r){return E.text(r.raw[c]);})).size>1?'<strong class="review-edit-diff"> 原行存在差异</strong>':'')+'<textarea data-edit-col="'+c+'" '+(group&&['位号','数量'].indexOf(f)>=0?'readonly':'')+'>'+html(value)+'</textarea></label>';
    }).join('');
    var missing=E.FIELDS.filter(function(f){return d.mapping[f]==null;}).map(function(f){return '<label>'+html(f)+'（补充列）<textarea data-edit-add="'+html(f)+'"></textarea></label>';}).join('');
    var correction = !group && state.result.checks.find(function(check){
      return check.key === key && check.rule === 'MATERIAL_CODE_CONFLICT' && check.suggestedCode;
    });
    el('reviewEditContent').innerHTML='<h3 id="reviewEditTitle">'+(group?'编辑并确认同料归并':'修改本行')+'</h3><p>仅修改本次BOM工作副本。保存后自动重新审查；本次确认不会放行其他检查项。</p>'
      +'<p>'+html(group?'原行 '+rows.map(function(r){return r.row;}).join('、')+' → 保留第 '+base.row+' 行；位号 '+group.refs.join('、')+'；数量 '+group.quantity:'第 '+base.row+' 行 · '+base.values['位号'])+'</p>'
      +(group?'<div class="review-coverage">请逐项核实功率、精度、耐压、品牌、采购编号及装配要求。'+html(group.reasons.join('；'))+'</div>':'')
      +'<details open><summary>原行完整对照</summary><div class="review-table-wrap"><table class="review-table"><thead><tr><th>字段</th>'+rows.map(function(r){return '<th>第'+r.row+'行 · '+html(r.values['位号'])+'</th>';}).join('')+'</tr></thead><tbody>'+d.headers.map(function(h,c){return '<tr><th>'+html(h||E.column(c)+'列')+'</th>'+rows.map(function(r){return '<td>'+html(r.raw[c])+'</td>';}).join('')+'</tr>';}).join('')+'</tbody></table></div></details>'
      +'<h4>保存后的内容（默认取第一行，请核对后修改）</h4><div class="review-edit-grid">'+fields+'</div>'
      +(missing?'<details><summary>补充未提供的字段</summary><div class="review-edit-grid">'+missing+'</div></details>':'')
      +'<div class="review-edit-grid"><label>确认人<input id="reviewEditReviewer" autocomplete="name" value="'+html(window.BOM_API&&window.BOM_API.user&&window.BOM_API.user.username||'')+'"></label><label>修改 / 归并依据<textarea id="reviewEditReason" placeholder="例如：依据图纸或规格书确认功率、精度及采购要求一致"></textarea></label></div>'
      +'<label class="review-edit-confirm"><input type="checkbox" id="reviewEditConfirmed">'+(group?'我已核对原行差异与装配要求，确认这些位号使用同一物料，并认可上方归并内容。':'我已核对修改内容及依据，确认保存到本次BOM。')+'</label>';
    if (correction) {
      var codeInput = el('reviewEditContent').querySelector('[data-edit-col="'+d.mapping['物料编码']+'"]');
      var hint = document.createElement('div');
      hint.className = 'review-coverage';
      hint.textContent = correction.message + ' ';
      var apply = document.createElement('button');
      apply.type = 'button';
      apply.className = 'review-detail-button';
      apply.textContent = '填入建议编码 ' + correction.suggestedCode;
      apply.onclick = function(){
        if (!currentResult()) return;
        codeInput.value = correction.suggestedCode;
        if (!el('reviewEditReason').value.trim()) el('reviewEditReason').value = correction.message;
        codeInput.focus();
      };
      hint.appendChild(apply);
      el('reviewEditContent').querySelector('details').before(hint);
    }
    el('reviewEditError').textContent='';el('reviewEditDialog').showModal();
  }
  async function saveEdit(){
    var session=editSession;if(!session||session.revision!==state.revision||!currentResult())return;
    var button=el('reviewEditSave');button.disabled=true;
    try{
      var additions={};el('reviewEditContent').querySelectorAll('[data-edit-add]').forEach(function(t){additions[t.dataset.editAdd]=t.value;});
      var change=window.BOMReviewEdit.change(state.primary,{keys:session.keys,values:Array.from(el('reviewEditContent').querySelectorAll('[data-edit-col]')).map(function(t){return t.value;}),additions:additions,roles:state.roles,reviewer:el('reviewEditReviewer').value,reason:el('reviewEditReason').value,confirmed:el('reviewEditConfirmed').checked},XLSX);
      var previous=state.primary, bytes=XLSX.write(change.wb,{bookType:'xlsx',type:'array'}),hash=await digest(bytes);
      if(session!==editSession||!el('reviewEditDialog').open||session.revision!==state.revision||previous!==state.primary||!currentResult())return;
      var next=Object.assign({},previous,{wb:change.wb,hash:hash,valid:true});
      next.doc=E.readWorkbook(next.wb,XLSX,{name:next.name,hash:hash,sheet:previous.doc.sheet,headerRow:previous.doc.headerRow,mapping:change.mapping,reviewContext:next.reviewContext});
      // Validate before committing the working copy; exceptions leave the current BOM intact.
      E.analyze(next.doc,state.source&&state.source.doc,{roles:state.roles,bindings:state.bindings,actuals:actuals(),materialLibrary:materialSnapshot()});
      state.undo.push({primary:previous,roles:Object.assign({},state.roles),bindings:Object.assign({},state.bindings)});state.edits.push(change.record);state.primary=next;
      session.keys.slice(1).forEach(function(key){delete state.roles[key];delete state.bindings[key];});
      invalidate();editor('primary');preview();updateEditStatus();run();
      message('已保存'+change.record.action+'并重新审查。请查看剩余冲突或待核实事项，再导出修改后BOM。');
    }catch(error){el('reviewEditError').textContent=error.message;}finally{button.disabled=false;}
  }
  function undoEdit(){
    var last=state.undo.pop();if(!last)return;
    state.primary=last.primary;state.roles=last.roles;state.bindings=last.bindings;state.edits.pop();invalidate();editor('primary');preview();updateEditStatus();run();message('已撤销上一次修改并重新审查。');
  }
  function openBomExport(){
    if(!currentResult()||!state.edits.length)return;
    var r=state.result,conflicts=r.auditCounts.abnormal+(r.fileCounts.abnormal||0);
    if(conflicts){el('reviewFilter').value='abnormal';renderResults();message('仍有 '+conflicts+' 项明确冲突，请通过“修改本行”修正并复审后导出BOM；可先导出审查报告。','error');return;}
    exportRevision=state.revision;
    var pending=r.auditCounts.unverified+(r.fileCounts.unverified||0);
    el('reviewBomContent').innerHTML='<h3 id="reviewBomTitle">导出修改后BOM</h3><p>已完成 '+state.edits.length+' 次修改，当前 '+r.auditCounts.total+' 行物料，明确冲突 0，待核实行 / 文件项 '+pending+'。</p><p>导出文件附带审查明细和人工修改记录；待核实事项仍保留原状态。其他表页保留，公式请在Excel打开后重新计算。</p>'+(pending?'<details open><summary>待核实范围</summary><ul>'+r.auditRows.filter(function(a){return a.status==='unverified';}).map(function(a){return '<li>'+html((a.scope==='file'?'文件范围':'第'+a.row+'行 '+a.refs)+'：'+a.finding)+'</li>';}).join('')+'</ul></details>':'')+'<label class="review-edit-confirm"><input type="checkbox" id="reviewBomConfirmed">我已阅读本次审查结果，知悉待核实范围，确认导出此版本BOM。</label>';
    el('reviewBomError').textContent='';el('reviewBomDialog').showModal();
  }
  function exportBom(){
    if(exportRevision!==state.revision||!currentResult()||!state.edits.length)return;
    if(!el('reviewBomConfirmed').checked){el('reviewBomError').textContent='请先阅读并勾选导出确认。';return;}
    try{
      var r=state.result;if(r.auditCounts.abnormal+(r.fileCounts.abnormal||0))throw new Error('当前存在明确冲突，请先修正后复审。');
      var D=window.BOMReviewEdit,wb=D.clone(state.primary.wb);
      D.appendSheet(wb,XLSX,'本次修改记录',D.logRows(state.edits));
      var data=[['项目','内容'],['审查时间',r.time],['导出确认时间',new Date().toISOString()],['规则版本',r.version],['本次BOM摘要',state.primary.hash],['确认范围','工程师已阅读审查结果并确认导出。人工归并仅适用于所记录的操作；待核实项仍待核实。'],['检查范围',r.officialVerification],['行号 / 位号','核对结果','具体原因','尚未覆盖']].concat(r.auditRows.map(function(a){return [a.scope==='file'?'文件范围':'第'+a.row+'行 '+a.refs,auditLabels[a.status],a.finding,listText(a.uncovered)];}));
      D.appendSheet(wb,XLSX,'本次审查结果',data);
      XLSX.writeFile(wb,state.primary.name.replace(/\.(xlsx?|csv)$/i,'')+'_修改后BOM.xlsx');el('reviewBomDialog').close();message('已导出修改后BOM，文件包含审查结果和人工修改记录。');
    }catch(error){el('reviewBomError').textContent=error.message;}
  }
  function remember(headers, rows, source, name,reviewContext){
    state.last={headers:headers.slice(),rows:JSON.parse(JSON.stringify(rows)),reviewContext:reviewContext?JSON.parse(JSON.stringify(reviewContext)):null,source:source?{rows:JSON.parse(JSON.stringify(source.rows||[])),fm:Object.assign({},source.fm),_fn:source._fn,_reviewWorkbook:source._reviewWorkbook?JSON.parse(JSON.stringify(source._reviewWorkbook)):null,_reviewBytes:source._reviewBytes?source._reviewBytes.slice(0):null}:null,name:name};
    var button=el('reviewLastBtn');if(button)button.disabled=false;
  }
  async function useLast(){
    if(!state.last)return;
    var last=state.last;
    var wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([last.headers].concat(last.rows)),'整理后BOM');
    var sequence=++state.serial.primary, sourceSequence=++state.serial.source;state.roles={};state.bindings={};state.edits=[];state.undo=[];updateEditStatus();el('reviewActuals').value='';invalidate();
    state.source=null;editor('source');el('reviewFile').value='';el('reviewSourceFile').value='';
    state.primary={wb:wb,name:last.name||'刚生成的线下BOM.xlsx',hash:'内存数据；请导出原文件获取文件SHA256',reviewContext:last.reviewContext};parseItem('primary',{headerRow:1});
    state.source=null;
    if(last.source&&last.source._reviewWorkbook){
      var sourceHash=last.source._reviewBytes?await digest(last.source._reviewBytes):'原始工作簿会话数据';
      if(sequence!==state.serial.primary||sourceSequence!==state.serial.source)return;
      state.source={wb:last.source._reviewWorkbook,name:last.source._fn||'本次原始立创BOM',hash:sourceHash};parseItem('source');
    }else if(last.source&&last.source.rows){
      var fields=Object.keys(last.source.fm||{});if(!fields.length)fields=E.FIELDS;
      var swb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(swb,XLSX.utils.aoa_to_sheet([fields].concat(last.source.rows.map(function(r){return fields.map(function(f){return r[f]||'';});}))),'原始立创BOM');
      state.source={wb:swb,name:last.source._fn||'本次立创BOM',hash:'转换会话数据（非原始文件摘要）'};parseItem('source',{headerRow:1});
    }else editor('source');
    showPanelDirect('review');run();message('已自动审查刚生成的线下BOM；默认只显示需要处理的问题。');
  }
  function boot(){
    if(!el('reviewPanel'))return;
    el('reviewPanel').insertAdjacentHTML('beforeend','<dialog id="reviewEditDialog" class="review-edit-dialog" aria-labelledby="reviewEditTitle"><div id="reviewEditContent"></div><p id="reviewEditError" class="review-error" role="alert"></p><div class="review-toolbar"><button type="button" id="reviewEditSave" class="btn btn-blue">确认保存并重新审查</button><button type="button" id="reviewEditCancel" class="btn">取消</button></div></dialog><dialog id="reviewBomDialog" class="review-edit-dialog" aria-labelledby="reviewBomTitle"><div id="reviewBomContent"></div><p id="reviewBomError" class="review-error" role="alert"></p><div class="review-toolbar"><button type="button" id="reviewBomSave" class="btn btn-green">确认导出BOM</button><button type="button" id="reviewBomCancel" class="btn">取消</button></div></dialog>');
    el('reviewEditSave').addEventListener('click',saveEdit);el('reviewEditCancel').addEventListener('click',function(){editSession=null;el('reviewEditDialog').close();});
    el('reviewEditDialog').addEventListener('cancel',function(){editSession=null;});
    el('reviewBomSave').addEventListener('click',exportBom);el('reviewBomCancel').addEventListener('click',function(){el('reviewBomDialog').close();});
    el('reviewExportBom').addEventListener('click',openBomExport);el('reviewUndo').addEventListener('click',undoEdit);updateEditStatus();
    document.addEventListener('bom-standard-sync-changed',function(){if(libraryChanged()){invalidate();message('公司标准库已更新，请重新审查。','stale');}});
    el('reviewFile').addEventListener('change',function(){load('primary',this.files[0]);});
    el('reviewSourceFile').addEventListener('change',function(){load('source',this.files[0]);});
    el('reviewClearSource').addEventListener('click',function(){state.serial.source++;state.source=null;el('reviewSourceFile').value='';editor('source');invalidate();});
    el('reviewRun').addEventListener('click',run);el('reviewExport').addEventListener('click',exportReport);
    el('reviewLastBtn').addEventListener('click',useLast);
    el('reviewFilter').addEventListener('change',renderResults);el('reviewSearch').addEventListener('input',renderResults);
    el('reviewRowSearch').addEventListener('input',preview);el('reviewActuals').addEventListener('input',invalidate);
    el('reviewPanel').addEventListener('click',function(ev){
      var edit=ev.target.closest('[data-review-edit], [data-review-merge]');if(edit){
        openEdit(edit.dataset.reviewEdit||edit.dataset.reviewMerge,!!edit.dataset.reviewMerge);
        if(edit.hasAttribute('data-focus-brand') && el('reviewEditDialog').open){
          var brandInput=el('reviewEditContent').querySelector('[data-edit-col="'+state.primary.doc.mapping['品牌']+'"]');
          if(brandInput){brandInput.focus();brandInput.select();}
        }
        return;
      }
      var filterCard=ev.target.closest('[data-review-filter]');
      if(filterCard){el('reviewFilter').value=filterCard.dataset.reviewFilter;renderResults();return;}
      var target=ev.target.closest('[data-review-evidence], [data-review-row]');if(target)evidence(target.dataset.reviewEvidence,target.dataset.reviewRow);
    });
    el('reviewPanel').addEventListener('change',function(ev){
      var t=ev.target;
      try{
        if(t.dataset.reviewSheet){parseItem(t.dataset.reviewSheet,{sheet:t.value});}
        else if(t.dataset.reviewHeader){var side=t.dataset.reviewHeader;parseItem(side,{sheet:state[side].doc.sheet,headerRow:Number(t.value)});}
        else if(t.dataset.reviewMap){var s=t.dataset.reviewMap, map={};el(s==='primary'?'reviewPrimaryConfig':'reviewSourceConfig').querySelectorAll('[data-review-map]').forEach(function(select){if(Number(select.value)>=0)map[select.dataset.field]=Number(select.value);});parseItem(s,{sheet:state[s].doc.sheet,headerRow:state[s].doc.headerRow,mapping:map});}
        else if(t.dataset.reviewRole){state.roles[t.dataset.reviewRole]=t.value;invalidate();}
        else if(t.dataset.reviewBinding){state.bindings[t.dataset.reviewBinding]=t.value;invalidate();}
      }catch(error){invalidate();message('设置无效：'+error.message,'error');}
    });
    invalidate();
  }
  window.BOM_REVIEW_UI={state:state,load:load,run:run,remember:remember,useLast:useLast,exportReport:exportReport};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot();
})();
