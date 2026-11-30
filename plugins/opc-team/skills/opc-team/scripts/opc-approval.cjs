'use strict';

// Text intent only. This does not authenticate a speaker or decide whether a
// scope restriction is compatible with the submitted proposal.
function classifyApproval(message) {
  const constraints = [];
  const result = (accepted, code, reason, ruleId) => ({ accepted, code, reason, ruleId,
    constraints, scopeReviewRequired: constraints.length > 0, authenticated: false });
  if (typeof message !== 'string' || !message.trim())
    return result(false, 'APPROVAL_TEXT_EMPTY', 'A real, non-empty user reply is required.', 'empty');
  const original = message.normalize('NFKC').trim();
  // Whole-reply stop and start conditions take priority over scope extraction.
  // Action boundaries distinguish a stop instruction from a stop-button object.
  if (/(?:^|[，,。；;！!\n]|(?:并且|并|而且|且|同时|然后|但是|但))(?:请|先|暂时|立即|现在|马上)*(?:暂停|取消|停止|终止|中止|撤回|暂缓|拒绝)(?!按钮|按键|控件|开关|图标|标签|文案|字段|接口|函数|方法|事件|处理器|菜单|选项)/u.test(original) ||
      /(?:不|暂不|先不|不要|别|勿|暂勿|切勿|禁止|不得)(?:再|先|现在|立即|马上|允许|可(?:以|能)?|能(?:够)?|应(?:该|当)?|准备好|打算|计划)?(?:现在|立即|马上|立刻)?(?:开始|实施|执行|开发|动工|开工|动手|继续|做)(?!按钮|按键|控件|开关|图标|标签|文案|字段|接口|函数|方法|事件|处理器|菜单|选项)/u.test(original) ||
      /(?:不是|并非)(?:现在|立即|马上|立刻|今天|此时|目前)(?:就|来)?(?:开始|实施|执行|开发|动工|开工|动手|继续|做)/u.test(original) ||
      /\b(?:cannot|can['’]t|couldn['’]t|mustn['’]t|shouldn['’]t|won['’]t|wouldn['’]t|unable\s+to)\s+(?:(?:currently|now|yet|immediately)\s+)*(?:approve|proceed|implement|execute|develop|start|begin|continue)\b/iu.test(original) ||
      /(?:^|[,.!?;\n]|\b(?:and|but|then|also)\b)\s*(?:please\s+)?(?:(?:do|immediately|now|temporarily)\s+)*(?:pause|cancel|stop|suspend|abort|hold|withdraw|reject|decline)\b(?!\s+(?:buttons?|controls?|icons?|labels?|fields?|handlers?|menus?|options?|functions?|methods?|events?|endpoints?)\b)/iu.test(original) ||
      /\b(?:do not|don't|not|never)\s+(?:approve|proceed|implement|execute|develop|start|begin|continue)\b(?!\s+(?:buttons?|controls?|icons?|labels?|fields?|handlers?|menus?|options?|functions?|methods?|events?|endpoints?)\b)/iu.test(original))
    return result(false, 'APPROVAL_DENIED_OR_DEFERRED', 'The original reply contains a refusal, cancellation or stop instruction; scope restrictions cannot remove it.', 'original-stop-intent');
  // Internal safeguards retain their existing compatibility. Pending budgets
  // and other future start conditions are not authorization to implement now.
  const conditionText = original
    .replace(/(?:实施|开发|执行|开始|动工|开工)(?:之)?前(?:请|先|务必|需要|必须|记得)*(?:备份(?:代码|文件|现有代码|现有文件|当前代码|当前文件)|保存现有修改|检查现有代码|运行(?:现有)?(?:测试|回归测试)|创建(?:隔离)?工作树)/gu, '')
    .replace(/\b((?:add|implement|develop|support|provide|create|update|build)\s+(?:(?:a|an|the)\s+)?)before\s*\/\s*after(?=\s+(?:comparison|diff|view|preview)\b)/giu, '$1comparison');
  if (/(?:实施|开发|执行|开始|动工|开工)(?:之)?前|(?:前提|条件)(?:是|为)|(?:等到|待到|直到|除非)|(?:先|须|需|需要|必须)[^。!！\n]{0,64}(?:再|才)(?:能|可|可以)?(?:实施|开发|执行|开始|动工|开工|做)/u.test(conditionText) ||
      /(?:等(?:待|到)?|待(?:到)?)[^。!！?？\n]{0,80}(?:再|才)(?:能|可|可以)?(?:实施|开发|执行|开始|动工|开工|做)/u.test(conditionText) ||
      /(?:预算|审批|授权|签字|合同|付款|资源|环境)[^。!！?？\n]{0,64}(?:之后|以后|后|再|才)(?:再|才)?(?:能|可|可以)?(?:实施|开发|执行|开始|动工|开工|做)/u.test(conditionText) ||
      /\b(?:provided that|subject to|on condition|unless|once|until|after|before)\b(?!\s+(?:buttons?|controls?|icons?|labels?|fields?|handlers?|menus?|options?)\b)/iu.test(conditionText) ||
      /(?:^|[,.!?;\n]|\b(?:and|but|then|also)\b)\s*(?:please\s+)?(?:wait|hold\s+off)\b(?!\s+(?:buttons?|controls?|icons?|labels?|fields?|handlers?|menus?|options?)\b)|\bwait\s+(?:for|until|to)\b/iu.test(conditionText))
    return result(false, 'APPROVAL_PREREQUISITE', 'The original reply defers implementation until a prerequisite is met; an internal scope review cannot satisfy that condition.', 'original-start-condition');
  let text = original;
  const affirmative = /(?:同意|批准|确认)[^。！？\n]{0,40}(?:方案|计划|实施|开发|执行|开始)|\b(?:i\s+)?approve(?:d)?\s+(?:(?:the|this)\s+)?(?:current\s+)?plan\b/iu.test(original);
  if (affirmative) {
    text = text.replace(/(?:但(?:是)?|不过|同时|并且|且)?(?:请)?(?:不要|别|不得|禁止|不允许|不)(?:再)?(?:修改|改动|更改|变更|触碰|删除|迁移|操作|调整|重构|写入|改)([^，,。；;！？!\n]+)/gu, (whole, object) => {
      const target = object.trim().replace(/^(?:任何的?|所有的?|全部的?|现有的?|当前的?)/u, '').trim();
      if (!target || /^(?:代码|文件|内容|东西|实现|实施|开发|操作|任何东西|所有内容)$/u.test(target) || /(?:实施|开发|执行|批准|同意|确认|之后|以后|前提|条件|除非|等到|如果|假如|要是)/u.test(target)) return whole;
      constraints.push(whole.trim()); return '';
    });
    text = text.replace(/\b(?:but\s+|and\s+)?(?:please\s+)?(?:do not|don't|never)\s+(?:modify|change|touch|delete|migrate|edit|refactor|write(?:\s+to)?)\s+([^,.;!?\n]+)/giu, (whole, object) => {
      const target = object.trim().replace(/^(?:(?:any|all|the|existing|current)\s+)+/iu, '').trim();
      if (!target || /^(?:code|files?|content|implementation|anything|everything)$/iu.test(target) || /\b(?:implement|implementation|execute|approve|approval|unless|until|once|if|when|after|before|provided|subject|pending|wait)\b/iu.test(target)) return whole;
      constraints.push(whole.trim()); return '';
    });
  }
  const scopeText = text
    .replace(/(?:新增|增加|实现|开发|支持|提供|添加)[^。!！\n]{0,8}只读(?:查询)?(?:接口|功能|页面|字段|视图|账号|权限)/gu, '')
    .replace(/\b(?:add|implement|develop|support|provide)\s+(?:an?\s+)?read[ -]?only\s+(?:query\s+)?(?:api|endpoint|interface|feature|field|view|account|permission)\b/giu, '');
  const deny = (code, reason, ruleId) => result(false, code, reason, ruleId);
  if (/(?:只读|仅供讨论|仅供参考|不改(?:动|写)?(?:代码|文件)|不要(?:修改|改动|写入)|保持.*只读)/u.test(scopeText))
    return deny('APPROVAL_READ_ONLY', 'The reply limits this task to read-only work or forbids implementation changes.', 'read-only');
  if (/(?:只|仅)(?:做|进行|给出|提供|完成|看|看看|审查|评估|分析|研究|讨论|规划|出|写|整理|提交|确认|核对|验证|检查|告诉)/u.test(text))
    return deny('APPROVAL_ANALYSIS_ONLY', 'The reply authorizes only analysis, review or another limited activity.', 'limited-activity');
  if (/(?:先)(?:做|进行|给(?:我|出)|提供|看|看看|审查|评估|分析|研究|讨论|规划|出|写|整理|提交|确认|核对|验证|检查|告诉)/u.test(text) &&
      !/(?:同意|批准|确认)[^。!！\n]{0,24}(?:实施|开发|执行)|(?:开始|直接|立即|现在)(?:实施|开发|执行)/u.test(text))
    return deny('APPROVAL_PREREQUISITE', 'The user requests another activity first without authorizing implementation now.', 'first-activity');
  if (/(?:做|进行|给出|提供|完成)(?:一(?:个|份|次|段))?(?:风险分析|成本(?:分析|预算|估算)|可行性分析|方案分析|只读审查|评审报告)/u.test(text))
    return deny('APPROVAL_ANALYSIS_ONLY', 'The requested deliverable is an analysis or review.', 'analysis-deliverable');
  if (/(?:例如|比如|举例|引用|示例|这句话|这段话|这句|原文|转述)[^。!！\n]{0,32}(?:批准|同意|按.*做)|[“「『"`][^”」』"`]*(?:批准|同意|approve|proceed)[^”」』"`]*[”」』"`]/iu.test(original))
    return deny('APPROVAL_QUOTED', 'An approval phrase is quoted or given as an example.', 'quoted-example');
  if (/\b(?:read[ -]?only|analysis only|review only|before (?:implementation|implementing|development|starting)|provided that|subject to|on condition|after you|once you|unless|would approve|might approve|could approve)\b/i.test(scopeText))
    return deny('APPROVAL_CONDITIONAL_OR_LIMITED', 'The reply is conditional, hypothetical or limited to read-only work.', 'english-condition');
  if (/(?:不含|不包括|不涉及)(?:实施|开发|修改|代码)|(?:仅|只)限[^。!！\n]{0,16}(?:方案|分析|评估|讨论)/u.test(text))
    return deny('APPROVAL_ANALYSIS_ONLY', 'Implementation is excluded from the authorized scope.', 'implementation-excluded');
  if (/\b(?:only|just)(?:\s+for)?\s+(?:analysis|review|research|planning|discussion|an? estimate|an? report)\b|\bpending\s+(?:approval|review|confirmation|a budget)\b/i.test(text))
    return deny('APPROVAL_ANALYSIS_ONLY', 'The reply requests analysis only or leaves an approval prerequisite pending.', 'english-limited');
  if (/[?？]|[吗么][。！!]*$/.test(original) || /(?:是否|能否|可否|要不要|如何|怎样|怎么)[^。！？\n]{0,16}(?:批准|同意|实施|开始)/.test(original))
    return deny('APPROVAL_QUESTION', 'A question does not authorize implementation.', 'question');
  // A stop-button name is a business object, not a request to stop the task.
  // Mask only recognized names; a separate stop or deferred-start clause above
  // still takes precedence over any affirmative or scoped approval.
  const intentText = text
    .replace(/((?:开发|新增|增加|实现|支持|提供|添加|改进|完善|调整|修改)(?:一个|一项|现有的)?)(?:暂缓|暂停|取消|拒绝|撤回|停止|终止|中止)(?=[\p{L}\p{N}_-]{0,16}(?:按钮|按键|控件|开关|图标|标签|文案|字段|接口|函数|方法|事件|处理器|菜单|选项|功能|流程|逻辑))/gu, '$1业务操作')
    .replace(/(?:暂缓|暂停|取消|拒绝|撤回|停止|终止|中止)(?=按钮|按键|控件|开关|图标|标签|文案|字段|接口|函数|方法|事件|处理器|菜单|选项)/gu, '控件')
    .replace(/\b(?:reject|decline|hold|wait|cancel|pause|stop|suspend|abort|withdraw)\b(?=\s+(?:buttons?|controls?|icons?|labels?|fields?|handlers?|menus?|options?|functions?|methods?|events?|endpoints?)\b)/giu, 'control');
  if (/(?:不|没|未)(?:予以|予|表示)?(?:同意|批准|通过)|(?:不|暂不|先不|不要|别)(?:再|先|现在|立即|马上|允许|可以)?(?:开始|实施|执行|开发|做)|(?:暂缓|暂停|取消|拒绝|撤回|停止)|(?:等等|等一下|等我确认|稍后再)|(?:等|待)(?:我|你|用户|老板)?(?:明确|再次|重新)?(?:批准|同意|确认)|(?:批准|同意|确认)(?:之后|以后|后|了)(?:再|才)/.test(intentText))
    return deny('APPROVAL_DENIED_OR_DEFERRED', 'The user refuses, pauses, withdraws or defers implementation.', 'denied-or-deferred');
  if (/\b(?:do not|don't|not|never|reject|decline|hold|wait|cancel|pause|stop|if|whether)\b/i.test(intentText) || /(?:如果|假如|要是)[^。！？\n]{0,24}(?:批准|同意|实施)/.test(intentText))
    return deny('APPROVAL_DENIED_OR_CONDITIONAL', 'The reply contains a refusal, pause or unresolved condition.', 'negative-or-conditional');
  const accepted = /(?:^|[，,。；;]\s*)(?:(?:我|本人)(?:已|已经|现在|正式|明确)?|现在|正式|明确)?批准(?=$|[\s，,。；;！!]|(?:该|此|这个|本次|当前|提交的)?(?:方案|计划)|(?:并|请|现在|立即|直接|开始|可以))/u.test(text) ||
    /(?:按照?|依照)(?:你(?:的)?|你们(?:的)?|上述|前述|推荐的?|已提交的|当前的?|这个|该|此)?(?:建议|方案|计划)(?:进行|来)?(?:修改|实现|实施|执行|开发)(?=$|[\s，,。；;！!])/u.test(text) ||
    /按(?:这个|该|此|当前)(?:方案|计划)?(?:来)?(?:做(?=$|[\s，,。；;！!])|实施|执行|开发)|按(?:已提交的|提交的)?(?:方案|计划)(?:来)?(?:做(?=$|[\s，,。；;！!])|实施|执行|开发)|(?:^|[，,。；;]\s*)(?:(?:我|本人)(?:已|已经|现在|正式|明确)?|现在|正式|明确)?(?:同意|确认通过|审核通过)[^。！？\n]{0,24}(?:方案|计划|实施|执行|开发|开始)|^(?:同意|可以开始|确认执行|开始实施|方案通过)[。！!]?$/u.test(text) ||
    /(?:跳过|无需|不要|不用|不必|不需要)(?:再|再次|二次)?[^。！？\n]{0,16}(?:确认|审批)[^。！？\n]{0,12}(?:直接|立即|现在|开始)[^。！？\n]{0,8}(?:做|实施|执行|开发)/u.test(text) ||
    /^(?:approved?|yes[, ]+(?:proceed|implement)|proceed(?: with (?:this|the) plan)?|implement (?:this|the) plan)[.!]?$/i.test(text) ||
    /\b(?:i\s+)?approve(?:d)?\s+(?:(?:the|this)\s+)?(?:current\s+)?plan\b/i.test(text);
  return accepted
    ? result(true, constraints.length ? 'APPROVAL_WITH_SCOPE' : 'APPROVAL_EXPLICIT', constraints.length
      ? 'Implementation is explicitly authorized with scope restrictions; compare them with the current proposal before recording approval.'
      : 'The reply explicitly authorizes the current implementation.', constraints.length ? 'scoped-implementation' : 'explicit-implementation')
    : deny('APPROVAL_NOT_EXPLICIT', 'No explicit authorization to implement the current proposal was recognized.', 'not-explicit');
}
function explicitApproval(message) { return classifyApproval(message).accepted; }
module.exports = { classifyApproval, explicitApproval };
