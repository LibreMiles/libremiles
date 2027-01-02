// Sync LibreMiles Kanban (org Project #1) Status from repo events.
// Auth: PROJECT_TOKEN (GitHub App / fine-grained PAT, org Projects RW).
// GITHUB_TOKEN cannot access organization Projects.
import { readFileSync } from 'node:fs';

export function desiredStatus(item) {
  // item: {kind:'issue'|'pr', state, merged, draft, assignees, labels, review, reopened}
  if (item.kind === 'pr' && item.state === 'closed' && !item.merged) return 'Archive';
  if (item.state === 'closed' || item.merged) return 'Done';
  if (item.review === 'changes_requested') return 'In progress';
  if (item.kind === 'pr') return item.draft ? 'In progress' : 'In review';
  if ((item.assignees?.length ?? 0) > 0 || item.labels?.includes('status:in-progress')) return 'In progress';
  if (item.labels?.includes('status:ready') || item.reopened) return 'Ready';
  return 'Backlog';
}
export function linkedIssueNumbers(text = '') {
  return [...new Set([...text.matchAll(/\b(?:closes|fixes|resolves|refs)\s+#(\d+)/gi)].map(m => +m[1]))];
}

const token = process.env.PROJECT_TOKEN;
const dry = process.env.DRY_RUN === '1';
async function gql(query, variables = {}) {
  if (dry) { console.log('[dry-run]', query.trim().split('\n')[0], JSON.stringify(variables)); return {}; }
  const r = await fetch('https://api.github.com/graphql', { method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }) });
  const j = await r.json();
  if (j.errors) throw new Error(JSON.stringify(j.errors));
  return j.data;
}
async function project() {
  const d = await gql(`query($o:String!,$n:Int!){organization(login:$o){projectV2(number:$n){id
    field(name:"Status"){... on ProjectV2SingleSelectField{id options{id name}}}}}}`,
    { o: 'LibreMiles', n: 1 });
  if (dry) return { id: 'dry', fieldId: 'dry', options: {} };
  const p = d.organization.projectV2;
  return { id: p.id, fieldId: p.field.id, options: Object.fromEntries(p.field.options.map(o => [o.name, o.id])) };
}
export function isSubIssue(item) { return !!item.parent; }
async function removeFromBoard(proj, contentId, label) {
  console.log(`${label} -> removed (sub-issue; epic card shows progress)`);
  if (dry) return;
  const added = await gql(`mutation($p:ID!,$c:ID!){addProjectV2ItemById(input:{projectId:$p,contentId:$c}){item{id}}}`,
    { p: proj.id, c: contentId });
  await gql(`mutation($p:ID!,$i:ID!){deleteProjectV2Item(input:{projectId:$p,itemId:$i}){deletedItemId}}`,
    { p: proj.id, i: added.addProjectV2ItemById.item.id });
}
async function sync(proj, contentId, status, label) {
  console.log(`${label} -> ${status}`);
  if (dry) return;
  const added = await gql(`mutation($p:ID!,$c:ID!){addProjectV2ItemById(input:{projectId:$p,contentId:$c}){item{id}}}`,
    { p: proj.id, c: contentId });
  const itemId = added.addProjectV2ItemById.item.id;
  if (status === 'Archive') {
    await gql(`mutation($p:ID!,$i:ID!){archiveProjectV2Item(input:{projectId:$p,itemId:$i}){item{id}}}`,
      { p: proj.id, i: itemId }); return;
  }
  const optionId = proj.options[status];
  if (!optionId) throw new Error(`Status option not found: ${status} (have ${Object.keys(proj.options)})`);
  await gql(`mutation($p:ID!,$i:ID!,$f:ID!,$o:String!){updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:{singleSelectOptionId:$o}}){projectV2Item{id}}}`,
    { p: proj.id, i: itemId, f: proj.fieldId, o: optionId });
}
function normalize(node, kind, extra = {}) {
  return { kind, state: node.state.toLowerCase(), merged: !!node.merged,
    draft: !!node.isDraft, assignees: node.assignees?.nodes ?? [],
    labels: (node.labels?.nodes ?? []).map(l => l.name), parent: node.parent ?? null, ...extra };
}
async function fetchNode(number) {
  const d = await gql(`query($n:Int!){repository(owner:"LibreMiles",name:"libremiles"){
    issueOrPullRequest(number:$n){__typename
    ... on Issue{id state parent{id} assignees(first:5){nodes{login}} labels(first:20){nodes{name}}}
    ... on PullRequest{id state merged isDraft body assignees(first:5){nodes{login}} labels(first:20){nodes{name}}}}}}`, { n: number });
  return d.repository.issueOrPullRequest;
}
async function main() {
  if (!token && !dry) throw new Error('PROJECT_TOKEN secret is not set (see docs/kanban-sync.md)');
  const proj = await project();
  const event = process.env.GITHUB_EVENT_PATH ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')) : {};
  if (process.env.RECONCILE === '1' || (!event.issue && !event.pull_request)) {
    const d = await gql(`query{repository(owner:"LibreMiles",name:"libremiles"){
      issues(first:100,states:[OPEN]){nodes{id number state parent{id} assignees(first:5){nodes{login}} labels(first:20){nodes{name}}}}
      pullRequests(first:100,states:[OPEN]){nodes{id number state merged isDraft body labels(first:20){nodes{name}}}}}}`);
    if (dry) { console.log('[dry-run] reconcile open issues/PRs'); return; }
    for (const i of d.repository.issues.nodes) { const it = normalize(i, 'issue'); if (isSubIssue(it)) await removeFromBoard(proj, i.id, `#${i.number}`); else await sync(proj, i.id, desiredStatus(it), `#${i.number}`); }
    for (const p of d.repository.pullRequests.nodes) {
      const s = desiredStatus(normalize(p, 'pr'));
      await sync(proj, p.id, s, `PR #${p.number}`);
      for (const n of linkedIssueNumbers(p.body)) { const node = await fetchNode(n);
        if (node?.__typename === 'Issue' && node.state === 'OPEN' && !node.parent) await sync(proj, node.id, s, `linked #${n}`); }
    }
    return;
  }
  const isPr = !!event.pull_request;
  const subject = event.pull_request ?? event.issue;
  const node = dry ? null : await fetchNode(subject.number);
  const review = event.review?.state?.toLowerCase() === 'changes_requested' ? 'changes_requested'
    : event.review?.state?.toLowerCase() === 'approved' ? 'approved' : undefined;
  const item = normalize(node ?? { state: subject.state, merged: subject.merged, isDraft: subject.draft,
    assignees: { nodes: subject.assignees ?? [] }, labels: { nodes: subject.labels ?? [] } },
    isPr ? 'pr' : 'issue', { review, reopened: event.action === 'reopened' });
  const status = desiredStatus(item);
  if (!isPr && isSubIssue(item)) { await removeFromBoard(proj, node?.id ?? subject.node_id, `#${subject.number}`); return; }
  await sync(proj, node?.id ?? subject.node_id, status, `#${subject.number}`);
  if (isPr) for (const n of linkedIssueNumbers(`${subject.title}\n${subject.body ?? ''}`)) {
    const linked = dry ? null : await fetchNode(n);
    if (dry || (linked?.__typename === 'Issue' && linked.state === 'OPEN' && !linked.parent))
      await sync(proj, linked?.id ?? `issue-${n}`, status === 'Archive' ? 'In progress' : status, `linked #${n}`);
  }
}
if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(e); process.exit(1); });
