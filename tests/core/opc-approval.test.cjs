'use strict';
const RUNTIME_SCRIPTS = require('node:path').resolve(__dirname, '../../plugins/opc-team/skills/opc-team/scripts');
const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyApproval, explicitApproval } = require(RUNTIME_SCRIPTS + '/opc-approval.cjs');

test('approval text explains recognized implementation authorization and its limits', () => {
  for (const message of ['同意方案，开始实施。', '按照你的建议进行修改', 'I approve the current plan.']) {
    const result = classifyApproval(message);
    assert.equal(result.accepted, true, message);
    assert.equal(result.code, 'APPROVAL_EXPLICIT');
    assert.equal(result.authenticated, false);
    assert.equal(result.scopeReviewRequired, false);
    assert.equal(explicitApproval(message), result.accepted);
  }
  assert.equal(classifyApproval(null).code, 'APPROVAL_TEXT_EMPTY');
  assert.equal(classifyApproval('收到').code, 'APPROVAL_NOT_EXPLICIT');
});

test('specific scope restrictions are retained for a separate proposal compatibility check', () => {
  for (const message of ['同意当前方案，开始实施，但不要修改数据库。', '批准方案，开始开发，不改共享配置。',
    'I approve the plan, but do not change the database schema.', 'I approve this plan; do not edit the deployment configuration.']) {
    const result = classifyApproval(message);
    assert.equal(result.accepted, true, message);
    assert.equal(result.code, 'APPROVAL_WITH_SCOPE', message);
    assert.equal(result.scopeReviewRequired, true);
    assert.equal(result.constraints.length, 1);
    assert.match(result.reason, /compare.*proposal/);
    assert.equal(explicitApproval(message), true);
  }
});

test('scope parsing cannot hide refusal, read-only intent, conditions, questions or quoted examples', () => {
  for (const message of [
    '同意方案，只做分析，不修改代码。', '批准方案但不允许实施', '同意方案，开始实施，但不要修改任何代码。',
    '同意方案，开始实施，但不要修改数据库，等我确认预算再开发。',
    '同意方案，开始实施，但不要修改数据库后再开发。', '同意方案，开始实施，但不要修改数据库好吗',
    '“同意方案，开始实施，但不要修改数据库”', '例如“同意方案，开始实施，但不要修改数据库”',
    'I approve the plan, but do not change any code.',
    'I approve the plan, but do not change the database, and wait for budget approval.',
    'I approve the plan, but do not change the database until I approve implementation.',
    '"I approve the plan, but do not change the database"', 'I do not approve the plan, but do not change the database.',
    'I approve the plan subject to budget confirmation.', 'I approve the plan only for analysis.',
    'I approve the plan, but do not change the database?', 'If I approve the plan, do not change the database.'
  ]) {
    const result = classifyApproval(message);
    assert.equal(result.accepted, false, message);
    assert.ok(result.code.startsWith('APPROVAL_'));
    assert.ok(result.reason && result.ruleId);
  }
});

test('whole-reply stop instructions cannot be swallowed by a scope restriction object', () => {
  for (const message of [
    '同意方案，开始实施，但不要修改数据库并暂停。',
    '同意方案，开始实施，但不要修改数据库并取消。',
    '同意方案，开始实施，但不要修改数据库并且请立即停止。',
    '同意方案，开始实施，但不要修改数据库，暂时别动手。',
    '同意方案，开始实施，但不要修改数据库并先别开工。',
    '同意方案，开始实施，但不要修改数据库并终止。',
    'I approve the plan, but do not change the database and stop.',
    'I approve the plan, but do not change the database and cancel.',
    'I approve the plan, but do not change the database and immediately pause.',
    'I approve the plan, but do not change the database and abort.',
    'I approve the plan, but do not change the database; do not proceed.'
  ]) {
    const result = classifyApproval(message);
    assert.equal(result.accepted, false, message);
    assert.equal(result.ruleId, 'original-stop-intent', message);
    assert.equal(result.scopeReviewRequired, false, message);
  }
});

test('whole-reply deferred starts remain conditional even with an affirmative scoped clause', () => {
  for (const message of [
    '同意当前方案，开始实施，但不要修改数据库，等预算批下来再动工。',
    '同意方案，开始实施，但不要修改数据库，待预算通过才开工。',
    '同意方案，开始实施，但不要修改数据库并等预算批下来再开工。',
    '同意方案，开始实施，但不要修改数据库，预算批下来后再动工。',
    '同意方案，开始实施，但不要修改数据库，审批通过后实施。',
    'I approve the plan, but do not change the database and wait for the budget.',
    'I approve the plan, but do not change the database; start once the budget is approved.',
    'I approve the plan, but do not change the database; begin after budget confirmation.',
    'I approve the plan, but do not change the database; confirm the budget before beginning.',
    'I approve the plan, but do not change the database and hold off.'
  ]) {
    const result = classifyApproval(message);
    assert.equal(result.accepted, false, message);
    assert.ok(['APPROVAL_PREREQUISITE', 'APPROVAL_DENIED_OR_DEFERRED'].includes(result.code));
    assert.equal(result.scopeReviewRequired, false, message);
  }
});

test('approval of a plan does not override negated or deferred permission to start', () => {
  for (const message of [
    '同意方案，但不是现在实施。', '同意方案，但现在还不能开始。',
    '同意方案，但暂勿实施。', '同意方案，暂勿开始。', '批准当前方案，但切勿现在开工。',
    '批准当前方案，但不得立即实施。', '同意方案，但不应该开始。', '同意方案，但还不能够开始。',
    '同意方案，但目前不能实施。', '批准当前方案，不过暂时不可以动工。',
    '同意方案，开始实施，但不要修改数据库，并且现在还不能开始。',
    'I approve the plan, but cannot start now.', "I approve the plan, but can't begin yet.",
    'I approve the plan, but can’t proceed now.', 'I approve the plan, but we are unable to implement it yet.'
  ]) {
    const result = classifyApproval(message);
    assert.equal(result.accepted, false, message);
    assert.equal(result.ruleId, 'original-stop-intent', message);
    assert.equal(result.scopeReviewRequired, false, message);
  }
});

test('named stop controls are implementation objects rather than stop instructions', () => {
  for (const message of [
    '同意当前方案，开发暂停按钮。', '同意当前方案，开发取消按钮。',
    '同意方案，开发取消订单接口。', '同意方案，增加取消支付功能。',
    '批准当前方案，新增停止菜单和撤回接口。',
    'I approve the plan; implement the pause button.',
    'I approve the plan; add the cancel handler and stop menu.',
    'I approve the plan, add a before/after comparison view.'
  ]) assert.equal(classifyApproval(message).accepted, true, message);
  for (const message of [
    '同意当前方案，开发暂停按钮，但是暂停。',
    '同意当前方案，开发取消按钮，不过现在还不能开始。',
    '同意方案，开发取消订单接口，但暂勿实施。',
    '同意方案，我希望取消这个开发任务。',
    'I approve the plan; implement the pause button, but stop.',
    'I approve the plan; add the cancel handler, but cannot start now.'
  ]) assert.equal(classifyApproval(message).accepted, false, message);
});

test('named controls and allowed internal safeguards retain normal scoped approval semantics', () => {
  for (const message of [
    '同意方案，开始实施，但不要修改暂停按钮。',
    '同意方案，开始实施，但不要修改取消按钮与停止菜单。',
    '同意方案，开始实施，但不要修改数据库；实施前先备份代码。',
    '同意方案，开始实施，但不要修改数据库；开工前先检查现有代码。',
    'I approve the plan, but do not change the stop button.',
    'I approve the plan, but do not change the pause button and cancel handler.'
  ]) {
    const result = classifyApproval(message);
    assert.equal(result.accepted, true, message);
    assert.equal(result.scopeReviewRequired, true, message);
  }
  for (const message of ['同意方案，实施前先备份代码', '同意方案，实施前先检查现有代码',
    '同意按当前方案实施，新增只读查询接口', 'I approve the plan; add a read-only API'])
    assert.equal(classifyApproval(message).accepted, true, message);
});
