import { test } from 'node:test';
import assert from 'node:assert/strict';
import { desiredStatus, linkedIssueNumbers, isSubIssue } from './project-sync.mjs';
test('status rules', () => {
  assert.equal(desiredStatus({kind:'pr',state:'open',draft:false}), 'In review');
  assert.equal(desiredStatus({kind:'pr',state:'open',draft:true}), 'In progress');
  assert.equal(desiredStatus({kind:'pr',state:'closed',merged:true}), 'Done');
  assert.equal(desiredStatus({kind:'pr',state:'closed',merged:false}), 'Archive');
  assert.equal(desiredStatus({kind:'issue',state:'closed'}), 'Done');
  assert.equal(desiredStatus({kind:'issue',state:'open',assignees:[{}]}), 'In progress');
  assert.equal(desiredStatus({kind:'issue',state:'open',labels:['status:in-progress']}), 'In progress');
  assert.equal(desiredStatus({kind:'issue',state:'open',labels:['status:ready']}), 'Ready');
  assert.equal(desiredStatus({kind:'issue',state:'open',reopened:true}), 'Ready');
  assert.equal(desiredStatus({kind:'issue',state:'open'}), 'Backlog');
  assert.equal(desiredStatus({kind:'pr',state:'open',review:'changes_requested'}), 'In progress');
});
test('linked issues', () => assert.deepEqual(linkedIssueNumbers('Closes #9 Refs #10 closes #9'), [9,10]));
test('sub-issues are hidden from board', () => {
  assert.equal(isSubIssue({parent:{id:'x'}}), true);
  assert.equal(isSubIssue({parent:null}), false);
  assert.equal(isSubIssue({}), false);
});
