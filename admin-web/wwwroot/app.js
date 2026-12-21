const workspace = document.querySelector("#workspace");
const staff = document.querySelector("#staff");
const navigation = document.querySelector("#navigation");
const pages = [
  ["home", "工作台", "E80F"], ["players", "玩家账号", "E716"], ["cases", "举报与反馈", "E8C4"],
  ["events", "赛事与对局", "E7C1"], ["notices", "运营公告", "E789"], ["rules", "玩法规则", "E8F1"],
  ["card-translator", "卡图翻译", "E8A5"], ["operations", "系统运维", "E968"], ["audit", "审计记录", "E81C"]
];
const sources = {player_report:"玩家举报", bug_report:"游戏反馈", qq_event:"群反馈", manual:"人工记录", consistency_doctor:"一致性巡检"};
const statuses = {new:"待分诊", triaged:"已分诊", investigating:"调查中", actioned:"已处置", resolved:"已解决", rejected:"已驳回", appealed:"申诉中", closed:"已关闭"};
const nextStatuses = {
  new:["triaged","rejected","closed"], triaged:["investigating","actioned","resolved","rejected","closed"],
  investigating:["actioned","resolved","rejected","closed"], actioned:["resolved","appealed","closed"],
  resolved:["appealed","closed"], rejected:["appealed","closed"], appealed:["investigating","actioned","resolved","closed"], closed:[]
};
const penaltyKinds = {mute:"禁言",match_ban:"禁止匹配",spectate_chat_ban:"禁止观战与聊天"};
function environmentName() { return identity.demo ? "本地演练库" : identity.production ? "正式服" : "已配置业务库"; }
const eventStatuses = {pending:"待审核",approved:"开放报名",swiss:"瑞士轮",cut:"淘汰赛",completed:"已结束",cancelled:"已取消",rejected:"已驳回"};
const tiers = {Silver:"银色",Gold:"金色",Rainbow:"棱彩"};
const auditNames = {case_transition:"案件状态变更",admin_player_search:"查询玩家",create_case:"创建案件",maintenance_set_intent:"请求变更维护模式",maintenance_set:"维护模式变更",player_title_grant_intent:"请求变更称号",player_title_grant:"玩家称号变更",match_environment_publish_intent:"请求发布匹配环境",match_environment_publish:"发布匹配环境",leader_intro_quote_publish_intent:"请求发布领航台词",leader_intro_quote_publish:"发布领航台词"};
const matchQueueLabels = {ranked:"标准排位",rankedWild:"超限排位",casualStandard:"标准休闲",casual:"超限休闲"};
let identity = {account:null, demo:false};
let generation = 0;
let noticeTimer;
let playerSearch = {by:"player", query:"", results:null, selected:null};

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function date(value) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("zh-CN",{month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false,timeZone:"Asia/Shanghai"}).format(new Date(value));
}
function href(page, values = {}) {
  const query = new URLSearchParams(Object.entries(values).filter(([,v])=>v !== null && v !== undefined && v !== ""));
  return "#"+page+(query.size ? "?"+query : "");
}
function link(label, page, values = {}) {
  return '<a class="link" href="'+esc(href(page,values))+'">'+esc(label)+'</a>';
}
function panel(title, contents, tail = "") {
  return '<section class="panel"><header class="panel-head"><h2>'+esc(title)+'</h2>'+tail+'</header>'+contents+'</section>';
}
function title(name, sub = "") {
  return '<header class="title-row"><div><h1>'+esc(name)+'</h1>'+(sub ? '<p>'+esc(sub)+'</p>' : '')+'</div></header>';
}
function blank(message) { return '<p class="blank">'+esc(message)+'</p>'; }
function badge(name, tone = "") { return '<span class="badge '+tone+'">'+esc(name)+'</span>'; }
function details(pairs) {
  return '<dl>'+pairs.map(([key,value])=>'<div class="kv"><dt>'+esc(key)+'</dt><dd>'+esc(value ?? "—")+'</dd></div>').join("")+'</dl>';
}
function record(text, sub, state, url, selected = false) {
  return '<a class="row" href="'+esc(url)+'"'+(selected?' aria-current="true"':'')+'><span class="row-title"><b>'+esc(text)+'</b><small>'+esc(sub)+'</small></span>'+state+'</a>';
}
function message(text) {
  const box = document.querySelector("#notice");
  box.textContent = text;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(()=>box.textContent="",3700);
}
const pageQueries = new Set();
function cancelPageQueries() {
  for (const request of pageQueries) request.abort();
  pageQueries.clear();
}
async function api(path, payload) {
  const controller = new AbortController();
  const reading = payload === undefined;
  if (reading) pageQueries.add(controller);
  const timer = setTimeout(()=>controller.abort(), reading ? 15000 : 30000);
  try {
  const options = {credentials:"same-origin",cache:"no-store", signal:controller.signal};
  if (payload !== undefined) Object.assign(options,{method:"POST",headers:{"Content-Type":"application/json","X-GrandUMI-Admin":"1"},body:JSON.stringify(payload)});
  const res = await fetch("/api/"+path,options);
  if (!res.ok) {
    if (res.status===401 && path.startsWith("work/")) { identity.account=null; playerSearch.results=null; showLogin(); }
    const body = await res.json().catch(()=>({}));
    throw new Error(body.error || ({401:"身份验证未通过，请重新登录。",403:"当前身份无权执行此操作。",429:"请求过于频繁，请稍后再试。"}[res.status]) || "请求失败，请重试。");
  }
  return res.status===204 ? null : await res.json();
  } catch(error) {
    if (controller.signal.aborted) throw new Error(reading ? "查询已取消或超时，请重试。" : "操作等待超时，请先核对操作记录再决定是否重试。");
    throw error;
  } finally {
    clearTimeout(timer);
    pageQueries.delete(controller);
  }
}
function nav(page) {
  navigation.innerHTML=identity.account ? pages.map(([id,name,icon],i)=>
    (i===0?'<p class="nav-title">值班工作区</p>':id==="operations"?'<p class="nav-title">系统</p>':'')+
    '<a class="nav-item" href="#'+id+'"'+(id===page?' aria-current="page"':'')+'><span class="symbol" aria-hidden="true">&#x'+icon+';</span>'+name+'</a>').join("") : "";
  const name=pages.find(p=>p[0]===page)?.[1] ?? "管理登录";
  document.querySelector("#location").textContent=name;
  document.title=name+" · GrandUMI 管理站";
  document.querySelector("#environment").textContent=environmentName();
  staff.innerHTML=identity.account ? '<span class="avatar" aria-hidden="true">'+esc([...identity.account][0])+'</span><strong>'+esc(identity.account)+'</strong><button class="quiet" data-signout>退出</button>':'';
  staff.querySelector("button")?.addEventListener("click",async()=>{
    try { await api("session/logout",{}); identity.account=null; playerSearch={by:"player",query:"",results:null,selected:null}; showLogin(); }
    catch(error){message(error.message);}
  });
}
function showLogin() {
  generation++;
  nav("");
  navigation.hidden=true;
  workspace.setAttribute("aria-busy","false");
  workspace.innerHTML='<section class="panel login"><div class="pane-body"><h1>登录管理中心</h1>'+
    (identity.demo ? '<p>当前为独立的本地演练库。</p><button class="btn primary" id="demo">进入演练工作台</button>' :
      '<form id="login" class="stack"><label class="field">管理员账号<input name="account" autocomplete="username" required maxlength="80"></label><label class="field">密码<input type="password" name="password" autocomplete="current-password" required maxlength="128"></label><button class="btn primary">登录</button></form>')+'</div></section>';
  const enter=async(e)=>{
    e.preventDefault();
    const button=workspace.querySelector("button");
    button.disabled=true;
    try {
      identity=identity.demo ? await api("session/demo",{}) : await api("session/login",Object.fromEntries(new FormData(e.target)));
      route();
    } catch(error){message(error.message); button.disabled=false;}
  };
  document.querySelector("#demo")?.addEventListener("click",enter);
  document.querySelector("#login")?.addEventListener("submit",enter);
}
function caseRow(c,params={}) {
  return record(c.title,(sources[c.source]??c.source)+" · "+(c.subjectAccount??"未关联账号"),
    badge(c.priority==="high" || c.priority==="critical" ? "优先" : statuses[c.status]??c.status,c.priority==="high"?"hot":""),
    href("cases",{...params,id:c.caseId}),c.caseId===params.id);
}
function eventRow(e,selected,pending=false) {
  return record(e.name,e.owner+" · "+e.capacity+" 人赛",badge(eventStatuses[e.status]??e.status,e.status==="pending"?"hot":"good"),href("events",{id:e.id,status:pending?"pending":null}),e.id===selected);
}
function auditRow(a) {
  const text = auditNames[a.operation] ?? a.operation;
  const subtitle = [a.actorAccount, date(a.createdAt)].join(" · ");
  const state = badge(({success:"成功",requested:"已请求",failed:"失败"}[a.result]) ?? a.result);
  if (a.operation === "case_transition" && a.target) {
    return record(text, subtitle, state, href("cases", {id:a.target}));
  }
  return '<div class="row"><span class="row-title"><b>'+esc(text)+'</b><small>'+esc(subtitle)+'</small></span>'+state+'</div>';
}
async function home() {
  const d=await api("work/overview");
  const nums=[
    ["待分诊",d.metrics.byStatus.new??0,"尚未分诊的案件","cases",{status:"new"}],
    ["待审赛事",d.pendingEvents,"当前赛事申请","events",{status:"pending"}],
    ["调查中",d.metrics.byStatus.investigating??0,"已进入调查","cases",{status:"investigating"}],
    ["案件总量",d.metrics.total,"全部状态","cases",{}]
  ];
  const metrics=nums.map(([label,value,sub,p,q])=>'<a class="metric" href="'+esc(href(p,q))+'"><span>'+label+'</span><b>'+(value??"—")+'</b><small>'+sub+'</small></a>').join("");
  const hero='<header class="hero"><h1>值班工作台</h1><p>'+esc(new Intl.DateTimeFormat("zh-CN",{month:"long",day:"numeric",weekday:"long",timeZone:"Asia/Shanghai"}).format(new Date(d.sampledAt)))+' · '+(identity.demo?"演练环境":"业务环境")+'</p></header>';
  return hero+'<div class="metrics">'+metrics+'</div><div class="columns"><div class="stack">'+
    panel("待处理案件",d.queue.map(c=>caseRow(c)).join("")||blank("待分诊队列已清空。"),link("查看全部","cases",{status:"new"}))+
    panel("待审赛事",d.events.map(e=>eventRow(e)).join("")||blank(d.pendingEvents===null?"赛事库尚未接入。":"当前没有待审核赛事。"),link("赛事与对局","events"))+
    '</div><div class="stack">'+panel("最近操作",d.audit.map(auditRow).join("")||blank("还没有特权操作记录。查询玩家或处理案件后可在这里追溯。"),link("审计记录","audit"))+
    panel("玩家快查",'<form class="pane-body" id="quick"><label class="field">账号或昵称<input type="search" name="query" required maxlength="32" placeholder="'+(identity.demo?'例如：海风':'输入账号或昵称')+'"></label><button class="btn">查询玩家</button></form>')+
    '</div></div>';
}
function bindHome() {
  workspace.querySelector("#quick").onsubmit=e=>{
    e.preventDefault();
    playerSearch={by:"player",query:new FormData(e.target).get("query").trim(),results:null,selected:null};
    location.hash="players";
  };
}
function pager(page, params, offset, hasNext) {
  if (!offset && !hasNext) return "";
  return '<div class="paging">'+(offset?link("上一页",page,{...params,id:null,offset:Math.max(0,offset-25)}):"<span></span>")+
    '<small>第 '+(Math.floor(offset/25)+1)+' 页</small>'+(hasNext?link("下一页",page,{...params,id:null,offset:offset+25}):"<span></span>")+'</div>';
}
async function casePage(q) {
  const offset=Math.max(0,Number(q.get("offset"))||0), status=q.get("status")||"", account=q.get("account")||"", id=q.get("id");
  const params={status,account,offset};
  const query=new URLSearchParams({status,account,offset});
  const [list,detail]=await Promise.all([api("work/cases?"+query),id?api("work/cases/"+encodeURIComponent(id)):null]);
  const filters='<div class="chips" aria-label="案件状态">'+[["","全部"],...Object.entries(statuses)].map(([k,v])=>
    '<a class="chip" aria-pressed="'+(k===status)+'" href="'+esc(href("cases",{status:k,account}))+'">'+v+'</a>').join("")+'</div>';
  let chosen=blank("选择一条案件，查看描述、负责人和处置记录。");
  if(detail){
    const c=detail.summary;
    const history=detail.events.map(e=>'<li><b>'+esc(e.actorAccount)+'</b> · '+esc(statuses[e.toStatus]??"创建记录")+'<time>'+esc(date(e.createdAt))+'</time>'+esc(e.note)+'</li>').join("");
    chosen='<div class="pane-body"><div>'+badge(statuses[c.status]??c.status)+'</div><h3>'+esc(c.title)+'</h3><p class="prose">'+esc(detail.description)+'</p>'+
      details([["关联账号",c.subjectAccount],["负责人",c.assignee??"待分配"],["记录编号",c.caseId],["房间 / 回放",[c.roomId,c.replayId].filter(Boolean).join(" / ")||"未关联"]])+
      (c.subjectAccount?'<button class="btn" data-lookup="'+esc(c.subjectAccount)+'">查询关联玩家</button>':'')+
      caseActions(detail)+
      '<h3>处置时间线</h3><ol class="timeline">'+history+'</ol></div>';
  }
  return title("举报与反馈",account?"关联账号 · "+account:"案件队列与处置时间线")+filters+'<div class="columns">'+
    panel("案件列表",list.items.map(c=>caseRow(c,{...params,id})).join("")||blank("当前条件下没有案件。"),'<small>'+list.total+' 条</small>').replace("</section>",pager("cases",params,offset,list.total>offset+25)+"</section>")+
    panel("案件详情",chosen)+'</div>';
}
function caseActions(detail) {
  const c = detail.summary;
  const next = nextStatuses[c.status] || [];
  const options = next.map(s => '<option value="'+s+'">'+statuses[s]+'</option>').join("");
  const evidence = detail.evidence.map(e => '<details><summary>'+esc(e.type)+' · '+esc(date(e.createdAt))+'</summary><pre class="prose">'+esc(e.payloadJson)+'</pre></details>').join("");
  const transitions = next.length ? '<form class="stack" data-case-action="transition"><label class="field">变更状态<select name="status">'+options+'</select></label><label class="field">负责人<input name="assignee" maxlength="80" value="'+esc(c.assignee || identity.account)+'"></label><label class="field">处置备注<textarea name="note" required maxlength="1000"></textarea></label><label class="field">处置结论<input name="disposition" maxlength="1000"></label><button class="btn primary">保存案件处置</button></form>' : "";
  const existing = detail.penalties.map(p => {
    const active = !p.revokedAt && p.expiresAt > Date.now();
    const revoke = active ? '<form class="stack" data-case-action="penalties/'+encodeURIComponent(p.penaltyId)+'/revoke"><label class="field">撤销原因<input name="note" required minlength="3" maxlength="1000"></label><button class="btn">撤销处罚</button></form>' : "";
    return '<section>'+details([["处罚账号",p.account],["处罚类型",penaltyKinds[p.kind]??p.kind],["到期",date(p.expiresAt)],["原因",p.reason],["状态",p.revokedAt?"已撤销":active?"生效中":"已到期"]])+revoke+'</section>';
  }).join("");
  const kinds = Object.entries(penaltyKinds).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join("");
  const penalty = '<details><summary>登记限时处罚</summary><form class="stack" data-case-action="penalties"><label class="field">目标账号<input name="account" required maxlength="80" value="'+esc(c.subjectAccount)+'"></label><label class="field">处罚类型<select name="kind">'+kinds+'</select></label><label class="field">到期时间（本机时间）<input name="expiresAt" type="datetime-local" required></label><label class="field">处罚依据<textarea name="reason" required minlength="3" maxlength="1000"></textarea></label><button class="btn">核对并执行处罚</button></form></details>';
  return evidence+transitions+existing+penalty;
}
function bindCases(q) {
  workspace.querySelector("[data-lookup]")?.addEventListener("click",e=>{
    playerSearch={by:"player",query:e.currentTarget.dataset.lookup,results:null,selected:null}; location.hash="players";
  });
  for (const form of workspace.querySelectorAll("[data-case-action]")) {
    let lastPayload, requestId;
    form.onsubmit = async event => {
      event.preventDefault();
      const payload = Object.fromEntries(new FormData(form));
      const action = form.dataset.caseAction;
      if (action === "penalties") {
        if (!confirm(environmentName()+"：确认对 "+payload.account+" 执行"+penaltyKinds[payload.kind]+"，至 "+payload.expiresAt.replace("T"," ")+"？")) return;
        payload.expiresAt = new Date(payload.expiresAt).toISOString();
      } else if (action.endsWith("/revoke") && !confirm(environmentName()+"：确认撤销这条处罚？")) return;
      const fingerprint = JSON.stringify(payload);
      if (lastPayload !== fingerprint) { lastPayload = fingerprint; requestId = crypto.randomUUID(); }
      const button = form.querySelector("button"); button.disabled = true;
      try {
        await api("work/cases/"+encodeURIComponent(q.get("id"))+"/"+action, {...payload,requestId});
        message("操作已保存并记入审计。"); await route();
      } catch(error) { message(error.message); button.disabled=false; }
    };
  }
}
async function players() {
  const state=playerSearch;
  if(state.query && state.results===null) state.results=await api("work/players",{by:state.by,query:state.query});
  const list=state.results, chosen=list?.find(p=>p.account===state.selected)??list?.[0];
  const tool='<form id="player-search" class="toolbar"><select name="by" aria-label="查询方式" class="by"><option value="player">账号 / 昵称</option><option value="qq" '+(state.by==="qq"?"selected":"")+'>完整 QQ 号</option></select><label class="search"><input type="search" name="query" aria-label="玩家关键词" placeholder="'+(state.by==="qq"?"输入完整 QQ 号":"输入账号或昵称")+'" maxlength="32" value="'+esc(state.query)+'" required></label><button class="btn primary">查询</button></form>';
  const rows=list?.map(p=>'<button class="row" type="button" data-player="'+esc(p.account)+'" aria-current="'+(p.account===chosen?.account)+'"><span class="row-title"><b>'+esc(p.displayName)+'</b><small>'+esc(p.account)+'</small></span>'+badge(p.qqMasked?"已绑定":"未绑定")+'</button>').join("");
  const profile=chosen?'<div class="pane-body"><h3>'+esc(chosen.displayName)+'</h3>'+details([["稳定账号",chosen.account],["绑定 QQ",chosen.qqMasked??"尚未绑定"],["绑定版本",chosen.bindingRevision],["最近登录",date(chosen.lastLoginAt)]])+link("查看关联案件","cases",{account:chosen.account})+'</div>':blank("选择查询结果查看账号与绑定状态。");
  const titles=chosen ? await playerTitles(chosen) : "";
  return title("玩家账号","共享账号查询")+tool+'<div class="columns">'+panel("查询结果",rows||blank(list?"未找到匹配的玩家。":identity.demo?"可输入「海风」查看同名玩家。":"请输入查询条件。"),list?'<small>'+list.length+' 条</small>':"")+panel("账号详情",profile)+'</div>'+titles;
}
async function playerTitles(player) {
  if (identity.demo) return panel("玩家称号",blank("接入游戏服务后可授予和替换称号。"));
  try {
      const {catalog,owned,granted,upgradeableCloudTitles=[]}=await api("work/player-titles?account="+encodeURIComponent(player.account));
    const option=title=>'<option value="'+esc(title)+'">'+esc(title)+'</option>';
    const available=catalog.filter(title=>!owned.includes(title));
      const cloudUpgrade="云赛事冠军 V";
      const priorCloudOptions=available.includes(cloudUpgrade)?upgradeableCloudTitles:[];
    const current='<div class="pane-body">'+details([["已拥有",owned.join("、")||"暂无"],["后台授予",granted.join("、")||"暂无"]]);
    if (!available.length) return panel("玩家称号",current+'<p>该玩家已拥有全部可选称号。</p></div>');
    return panel("玩家称号",current+
      '<form id="player-title-grant" class="stack" data-account="'+esc(player.account)+'" data-name="'+esc(player.displayName)+'">'+
      '<label class="field">选择称号<select name="title" required><option value="">请选择</option>'+available.map(option).join("")+'</select></label>'+
        (granted.length||priorCloudOptions.length?'<label class="field">替换已有称号<select name="previousTitle"><option value="">新增称号</option>'+granted.map(option).join("")+
          priorCloudOptions.map(title=>'<option value="'+esc(title)+'" data-upgrade-target="'+esc(cloudUpgrade)+'" disabled>'+esc(title)+'（可升级为 V）</option>').join("")+'</select></label>':"")+
      '<p>玩家下次登录时会收到提醒。</p><button type="submit" class="btn primary">核对并授予</button></form></div>');
  } catch(error) {
    return panel("玩家称号",blank(error.message));
  }
}
function bindPlayers() {
  const form=workspace.querySelector("#player-search");
  form.onsubmit=e=>{ e.preventDefault(); playerSearch={by:form.elements.by.value,query:form.elements.query.value.trim(),results:null,selected:null}; route(); };
  form.elements.by.onchange=()=>{form.elements.query.value="";form.elements.query.placeholder=form.elements.by.value==="qq"?"输入完整 QQ 号":"输入账号或昵称";form.elements.query.focus();};
  workspace.querySelectorAll("[data-player]").forEach(b=>b.onclick=()=>{playerSearch.selected=b.dataset.player;route();});
  const grant=workspace.querySelector("#player-title-grant");
  if (!grant) return;
    const previous=grant.elements.previousTitle;
    if (previous) grant.elements.title.onchange=()=>{
      for (const option of previous.querySelectorAll("[data-upgrade-target]")) {
        option.disabled=option.dataset.upgradeTarget!==grant.elements.title.value;
        if (option.disabled&&option.selected) previous.value="";
      }
    };
  let pending;
  grant.onsubmit=async event=>{
    event.preventDefault();
    const fields=new FormData(grant);
    const title=fields.get("title"), previousTitle=fields.get("previousTitle")||null;
    const {account,name}=grant.dataset;
    const action=previousTitle ? "把「"+previousTitle+"」替换为「"+title+"」" : "授予「"+title+"」";
    if (!window.confirm("玩家："+name+"（"+account+"）\n"+action+"？")) return;
    if (pending?.title!==title || pending?.previousTitle!==previousTitle)
      pending={account,title,previousTitle,requestId:crypto.randomUUID()};
    const button=grant.querySelector("button");
    button.disabled=true;
    try {
      await api("work/player-titles",pending);
      message("称号操作已保存，玩家下次登录会收到提醒。");
      if (workspace.contains(grant)) await route();
    } catch(error) {
      message(error.message);
      button.disabled=false;
    }
  };
}
async function events(q) {
  const d=await api("work/events");
  const pending = q.get("status") === "pending";
  const items = pending ? d.items.filter(e => e.status === "pending") : d.items;
  const selected=items.find(e=>e.id===q.get("id"))??items[0];
  const filter = '<div class="chips"><a class="chip" aria-pressed="'+!pending+'" href="#events">全部赛事</a><a class="chip" aria-pressed="'+pending+'" href="#events?status=pending">待审核</a></div>';
  return title("赛事与对局","赛事名单与报名概况")+filter+'<div class="columns">'+panel("赛事列表",items.map(e=>eventRow(e,selected?.id,pending)).join("")||blank(d.available?"暂无赛事。":"本环境尚未配置赛事库。"))+
    panel("赛事详情",selected?'<div class="pane-body"><h3>'+esc(selected.name)+'</h3>'+details([["赛事编号",selected.id],["举办者",selected.owner],["状态",eventStatuses[selected.status]??selected.status],["参赛人数",selected.entrants+" / "+selected.capacity],["开赛时间",date(selected.startsAt)]])+'</div>':blank("暂无可查看赛事。"))+'</div>';
}
function draftKey() { return "grandumi.admin.notice."+String(identity.demo)+"."+identity.account; }
function notices() {
  const draft=localStorage.getItem(draftKey())??"";
  return title("运营公告","本机草稿与玩家端滚动公告预览")+'<div class="columns">'+panel("编辑草稿",'<form class="pane-body" id="draft"><label class="field">公告内容<textarea required maxlength="200" name="content">'+esc(draft)+'</textarea></label><div class="actions"><small id="counter"></small><button class="btn primary">保存本机草稿</button></div></form>')+
    panel("玩家端预览",'<div class="pane-body"><div class="broadcast" id="preview"></div><small>首版开放草稿编辑，发布仍使用现有管理中心。</small></div>')+'</div>';
}
function bindNotices() {
  const f=workspace.querySelector("#draft"), input=f.elements.content;
  function refresh(){workspace.querySelector("#counter").textContent=input.value.length+" / 200";workspace.querySelector("#preview").textContent=input.value||"公告预览";}
  refresh(); input.oninput=refresh;
  f.onsubmit=e=>{e.preventDefault();localStorage.setItem(draftKey(),input.value);message("草稿已保存在本机。");};
}
async function rules(q) {
  const view=q.get("view") || "hex";
  const tabs='<div class="chips" aria-label="玩法规则分类">'+
    [["hex","海克斯品质"],["match","匹配环境"],["leader-quotes","领航出场台词"]].map(([key,label])=>
      '<a class="chip" href="'+esc(href("rules",{view:key==="hex"?null:key}))+
      '" aria-pressed="'+(view===key)+'">'+label+'</a>').join("")+'</div>';
  if (view==="match") return title("玩法规则","配置排位与休闲使用的卡池") + tabs + await matchEnvironment(q);
  if (view==="leader-quotes") return title("玩法规则","管理开场动画中显示的领航台词") + tabs + await leaderIntroQuotes(q);
  const items=await api("work/rules"), tier=q.get("tier")||"", filtered=items.filter(h=>!tier||h.tier===tier);
  return title("玩法规则","当前数据环境使用的海克斯品质配置")+tabs+'<div class="chips">'+[["","全部"],...Object.entries(tiers)].map(([key,label])=>'<a class="chip" aria-pressed="'+(tier===key)+'" href="'+esc(href("rules",{tier:key}))+'">'+label+'</a>').join("")+'</div>'+
    panel("海克斯目录",filtered.map(h=>'<div class="row"><div class="row-title"><b>'+esc(h.name)+'</b><small>'+esc(h.description)+'</small></div>'+badge(tiers[h.tier]??h.tier)+'</div>').join("")||blank("没有该品质的条目。"),'<small>'+filtered.length+' 项</small>');
}
async function leaderIntroQuotes(q) {
  try {
    const {nodeId,revision,maximumLength,leaders}=await api("work/leader-intro-quotes");
    const query=(q.get("q")||"").trim();
    const term=query.toLowerCase();
    const found=leaders.filter(card=>card.number.toLowerCase().includes(term)||card.name.toLowerCase().includes(term));
    const selected=found.find(card=>card.number===q.get("leader")) || found[0];
    const search='<form class="toolbar" id="leader-quote-search"><label class="search">'+
      '<input type="search" name="query" aria-label="领航卡号或名称" placeholder="输入领航卡号或名称" value="'+esc(query)+
      '"></label><button class="btn primary">查询</button></form>';
    const list=found.map(card=>'<a class="row" href="'+esc(href("rules",{view:"leader-quotes",q:query,leader:card.number}))+
      '" aria-current="'+(card===selected)+'"><span class="row-title"><b>'+esc(card.name)+'</b><small>'+
      esc(card.number)+'</small></span>'+badge(card.quote===null?"默认":"自定义")+'</a>').join("");
    const editor=selected?'<form class="pane-body stack" id="leader-quote-editor" data-node="'+esc(nodeId)+
      '" data-revision="'+esc(revision)+'" data-number="'+esc(selected.number)+'" data-name="'+esc(selected.name)+'">'+
      '<h3>'+esc(selected.name)+' <small>'+esc(selected.number)+'</small></h3>'+
      '<label class="field">出场台词<textarea name="quote" maxlength="'+esc(maximumLength)+'" rows="3" placeholder="'+
      esc(selected.defaultQuote)+'">'+esc(selected.quote??"")+'</textarea><small>单行文字，留空发布将恢复默认台词。</small></label>'+
      details([["默认台词",selected.defaultQuote]])+
      '<div class="actions"><button class="btn primary">发布台词</button></div></form>':blank("请先选择领航。");
    return search+'<div class="columns">'+panel("领航列表",'<div class="leader-quote-list">'+
      (list||blank("没有匹配的领航。"))+'</div>','<small>'+found.length+' 张</small>')+
      panel("台词编辑",editor,'<small>生效版本 '+esc(revision)+'</small>')+'</div>';
  } catch(error) {
    return panel("领航出场台词",blank(error.message));
  }
}
function bindLeaderIntroQuotes() {
  const search=workspace.querySelector("#leader-quote-search");
  if (search) search.onsubmit=event=>{
    event.preventDefault();
    location.hash=href("rules",{view:"leader-quotes",q:search.elements.query.value.trim()});
  };
  const form=workspace.querySelector("#leader-quote-editor");
  if (!form) return;
  form.onsubmit=async event=>{
    event.preventDefault();
    const {node,revision,number,name}=form.dataset;
    const quote=form.elements.quote.value.trim()||null;
    const action=quote?"发布出场台词":"恢复默认台词";
    if (!window.confirm("为「"+name+"」（"+number+"）"+action+"？")) return;
    const button=form.querySelector("button");
    button.disabled=true;
    try {
      await api("work/leader-intro-quotes",{number,quote,nodeId:node,expectedRevision:Number(revision),requestId:crypto.randomUUID()});
      message(quote?"台词已发布。":"已恢复默认台词。");
      if (workspace.contains(form)) await route();
    } catch(error) {
      message(error.message);
      button.disabled=false;
    }
  };
}
async function matchEnvironment(q) {
  try {
    const {nodeId,snapshot,availableSets}=await api("work/match-environment");
    const selected=q.get("queue");
    const queue=Object.hasOwn(matchQueueLabels,selected)?selected:"ranked";
    const environment=snapshot.queues[queue];
    const links='<div class="chips" aria-label="匹配队列">'+Object.entries(matchQueueLabels).map(([key,label])=>
      '<a class="chip" aria-pressed="'+(queue===key)+'" href="'+esc(href("rules",{view:"match",queue:key}))+'">'+label+'</a>').join("")+'</div>';
    return links + panel(matchQueueLabels[queue],
      '<form class="pane-body stack" id="match-environment-form" data-node="'+esc(nodeId)+'" data-queue="'+queue+
      '" data-revision="'+esc(snapshot.revision)+'">'+
      '<label class="field">环境名称<input name="name" required maxlength="32" value="'+esc(environment.name)+'"></label>'+
      '<label class="field">可用卡集<textarea name="allowedSets" rows="3" placeholder="例如 OP18, ST37, ST38">'+esc(environment.allowedSets.join(", "))+'</textarea>'+
      '<small>用逗号、空格或换行分隔。留空时开放所有符合当前规则的卡集。</small></label>'+
      '<details><summary>查看卡集编号</summary><p>'+esc(availableSets.join("、"))+'</p></details>'+
      '<label class="field">额外禁卡<textarea name="bannedCards" rows="3" placeholder="例如 OP18-118">'+esc(environment.bannedCards.join(", "))+'</textarea>'+
      '<small>填写卡牌编号，适用于领航和主卡组。该队列的现有轮换及禁卡规则同时生效。</small></label>'+
      '<div class="actions"><button type="submit" class="btn primary">发布环境</button></div></form>',
      '<small>生效版本 '+esc(snapshot.revision)+'</small>');
  } catch(error) {
    return panel("匹配环境",blank(error.message));
  }
}
function bindMatchEnvironment() {
  const form=workspace.querySelector("#match-environment-form");
  if (!form) return;
  form.onsubmit=async e=>{
    e.preventDefault();
    const {node,queue,revision}=form.dataset;
    const name=form.elements.name.value.trim();
    const tokens=field=>form.elements[field].value.split(/[\s,，、]+/).filter(Boolean);
    if (!window.confirm("发布「"+matchQueueLabels[queue]+"」的环境「"+name+"」？玩家大厅将立即同步。")) return;
    const button=form.querySelector("button");
    button.disabled=true;
    try {
      await api("work/match-environment",{queue,name,allowedSets:tokens("allowedSets"),bannedCards:tokens("bannedCards"),
        nodeId:node,expectedRevision:Number(revision),requestId:crypto.randomUUID()});
      message("匹配环境已发布。");
      if (workspace.contains(form)) await route();
    } catch(error) {
      message(error.message);
      button.disabled=false;
    }
  };
}
async function operations() {
  const [d, rt, findings, control] = await Promise.all([
    api("work/operations"), api("work/runtime").catch(()=>({available:false})), api("work/findings"), api("work/maintenance")
  ]);
  const runtime = rt.available ? details([["活动槽位",rt.slot],["游戏连接",rt.connections],["进行中房间",rt.rooms],["卡效版本",rt.ruleset],["部署提交",rt.commit]]) : blank("当前环境未连接正式服运行实例。");
  const state = control.state;
  const enabled = state?.enabled ?? (rt.available ? rt.maintenance : null);
  const maintenance = details([
    ["状态", enabled === null ? "未知" : enabled ? "已开启" : "已关闭"],
    ["进行中房间", state?.activeRoomCount ?? (rt.available ? rt.rooms : "—")],
    ["开启时间", state?.startedAt ? date(state.startedAt) : "—"],
  ]);
  const action = control.available
    ? '<p>开启后暂停新对局，清理匹配队列和等待房间。已开始的对局可以继续。</p>' +
      '<button id="maintenance-toggle" class="btn primary" data-enabled="'+state.enabled+'" data-node="'+esc(state.nodeId)+'">'+
      (state.enabled ? "关闭维护" : "开启维护")+'</button>'
    : '<p>维护控制通道暂不可用。请确认游戏服务已启用独立后台维护接口。</p>';
  return title("系统运维","管理站连接状态")+'<div class="columns">'+panel("服务状态",'<div class="pane-body">'+details([["数据模式",d.mode],["案件服务","可用"],["近 30 天案件",d.cases],["赛事数据",d.eventsConnected?"已接入":"未配置"],["最近采样",date(d.sampledAt)]])+'<button id="refresh" class="btn">重新采样</button></div>')+
    panel("游戏服务",'<div class="pane-body">'+runtime+'</div>')+'</div>'+
    panel("维护模式",'<div class="pane-body">'+maintenance+action+'</div>')+
    panel("待处理巡检项",findings.map(f=>'<div class="row"><div class="row-title"><b>'+esc(f.findingKey)+'</b><small>'+esc(f.scope)+' · '+esc(date(f.lastSeenAt))+'</small></div>'+badge(f.severity)+'</div>').join("") || blank("没有待处理巡检项。"));
}
function bindOperations() {
  workspace.querySelector("#refresh").onclick=route;
  const button=workspace.querySelector("#maintenance-toggle");
  if (!button) return;
  button.onclick=async ()=>{
    const expectedEnabled=button.dataset.enabled==="true";
    const enabled=!expectedEnabled;
    const confirmText=enabled ? "开启维护将暂停新开对局，并取消等待中的匹配、邀请和好友房。当前对局可继续。确定开启维护？"
      : "关闭维护后，玩家可开始新对局。确定关闭维护？";
    if (!window.confirm(confirmText)) return;
    button.disabled=true;
    try {
      const state=await api("work/maintenance",{enabled,expectedEnabled,nodeId:button.dataset.node,requestId:crypto.randomUUID()});
      message(state.enabled ? "维护模式已开启。" : "维护模式已关闭。");
    } catch(error) {
      message(error.message);
    } finally {
      if (workspace.contains(button)) await route();
    }
  };
}
async function audit(q) {
  const offset=Math.max(0,Number(q.get("offset"))||0),rows=await api("work/audit?offset="+offset);
  return title("审计记录","玩家查询与特权操作记录")+panel("最近操作",rows.map(auditRow).join("")||blank("当前没有操作记录。"),'<button class="btn" id="verify-audit">校验审计链</button>')+pager("audit",{},offset,rows.length===25);
}
async function cardTranslator(q) {
  await api("work/card-translator/access");
  const mode=q.get("vision")==="1" ? "?vision=1" : "";
  return '<iframe title="卡图翻译" class="card-studio" src="/api/work/card-translator/index.html'+mode+'"></iframe>';
}
const screens={home,players,cases:casePage,events,notices,rules,"card-translator":cardTranslator,operations,audit};
async function route() {
  if(!identity.account){showLogin();return;}
  const seq=++generation;
  cancelPageQueries();
  const [requested,search]=location.hash.slice(1).split("?");
  const page=Object.hasOwn(screens,requested)?requested:"home", q=new URLSearchParams(search);
  nav(page); navigation.hidden=false;
  workspace.setAttribute("aria-busy","true");
  try {
    const html=await screens[page](q);
    if(seq!==generation)return;
    workspace.innerHTML=html;
    if(page==="home")bindHome();
    if(page==="players")bindPlayers();
    if(page==="cases")bindCases(q);
    if(page==="notices")bindNotices();
    if(page==="rules"){bindMatchEnvironment();bindLeaderIntroQuotes();}
    if(page==="operations")bindOperations();
    if(page==="audit")workspace.querySelector("#verify-audit").onclick=async e=>{
      const b=e.currentTarget; b.disabled=true;
      try { const result=await api("work/audit/verify"); message(result.valid?"审计链完整。":"审计链校验异常。"); }
      catch(error){message(error.message);} finally{b.disabled=false;}
    };
  } catch(error){
    if(seq!==generation)return;
    workspace.innerHTML=panel("载入失败",'<div class="pane-body"><p>'+esc(error.message)+'</p><button id="retry" class="btn">重试</button>'+link("返回工作台","home")+'</div>');
    workspace.querySelector("#retry").onclick=route;
    if(page==="players")playerSearch={by:"player",query:"",results:null,selected:null};
  } finally {if(seq===generation)workspace.setAttribute("aria-busy","false");}
}
window.addEventListener("hashchange",route);
try {
  identity=await api("session");
  if(identity.demo && !identity.account) identity=await api("session/demo",{});
  await route();
} catch(error){workspace.innerHTML=blank(error.message);workspace.setAttribute("aria-busy","false");}
